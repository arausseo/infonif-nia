import { cpus } from "node:os";
import { medirCalidad, type Calidad } from "./calidad.js";
import { conLimite, reconocer } from "./ocr.js";
import type { DocumentoPdf, LineaPdf } from "./pdf.js";

/**
 * De página de PDF a texto utilizable, decidiendo **página a página**.
 *
 * Por página y no por documento porque así vienen: el mismo depósito mezcla
 * páginas nativas, escaneos y escaneos con una capa de OCR ajena. Endesa 2020
 * tiene 46 páginas de memoria nativas y 68 con esa capa, intercaladas.
 */

/** `capa`: la capa de texto del PDF, sea nativa o la que puso el Registro. `ocr`: la nuestra. */
export type Origen = "capa" | "ocr";

/**
 * - `formulario`: los modelos del Registro (balance, PyG…). Sus cifras ya llegan
 *   por API y su OCR es el peor de todos: se saltan.
 * - `indice`: líneas con puntos de relleno. No aportan texto.
 * - `vacia`: portadas, páginas de firmas, separadores.
 */
export type TipoPagina = "contenido" | "formulario" | "indice" | "vacia";

export interface PaginaLeida {
  numero: number;
  tipo: TipoPagina;
  origen: Origen;
  /** Giro aplicado antes del OCR. 0 salvo en tablas apaisadas. */
  grados: number;
  lineas: LineaPdf[];
  calidad: Calidad;
}

/** Por debajo de esto, una página de OCR se intenta en las otras tres orientaciones. */
const CALIDAD_PARA_GIRAR = 0.8;

/** Por debajo de esto, la capa de texto de un escaneo no se usa y se hace OCR. */
const CALIDAD_CAPA = 0.9;

/** Más de un 3 % de «palabras» de veinte letras o más: la capa ha perdido los espacios. */
function tienePalabrasPegadas(lineas: readonly LineaPdf[]): boolean {
  const texto = lineas.map((l) => l.texto).join(" ");
  const total = (texto.match(/\p{L}{4,}/gu) ?? []).length;
  const pegadas = (texto.match(/\p{L}{20,}/gu) ?? []).length;
  return total > 0 && pegadas / total > 0.03;
}

/**
 * Los modelos del Registro llevan en todas sus páginas el hueco de las firmas y
 * una lista de códigos de cinco cifras. Una memoria no tiene ninguna de las dos
 * cosas: los importes van con punto de millar.
 */
export function esFormulario(texto: string): boolean {
  if (/espacio\s+destinado\s+para\s+las\s+firmas/i.test(texto)) return true;
  // Las hojas complementarias del Registro: acciones propias (A1–A8),
  // información medioambiental, hoja COVID, datos de identificación. Formularios
  // también, aunque sin códigos: se reconocen por la cabecera.
  const cabecera = texto.split("\n").slice(0, 6).join(" ");
  if (/MODELO\s+DE\s+DOCUMENTOS?\b|^HOJA\s+COVID|DATOS\s+GENERALES\s+DE\s+IDENTIFICACI/i.test(cabecera)) return true;
  const codigos = new Set(texto.match(/(?<![\d.,])[1-9]\d{4}(?![\d.,])/g) ?? []);
  return codigos.size >= 8;
}

export function esIndice(lineas: readonly LineaPdf[]): boolean {
  const conRelleno = lineas.filter((l) => /\.{5,}|(?:\.\s){4,}|…{2,}/.test(l.texto)).length;
  return conRelleno >= 5 && conRelleno >= lineas.length * 0.3;
}

/** Texto de Tesseract a líneas. Una línea en blanco separa párrafos. */
function lineasDeOcr(texto: string): LineaPdf[] {
  const lineas: LineaPdf[] = [];
  for (const cruda of texto.split(/\r?\n/)) {
    const limpia = cruda.replace(/\s+/g, " ").trim();
    if (!limpia) {
      if (lineas.length > 0) lineas[lineas.length - 1]!.finBloque = true;
      continue;
    }
    lineas.push({ texto: limpia, negrita: false, tamano: 0, finBloque: false });
  }
  if (lineas.length > 0) lineas[lineas.length - 1]!.finBloque = true;
  return lineas;
}

async function ocrConOrientacion(
  pdf: DocumentoPdf,
  numero: number,
  idioma: string,
): Promise<{ texto: string; grados: number; calidad: Calidad }> {
  const intentar = async (grados: number) => {
    const texto = await reconocer(pdf.renderizar(numero, { grados }), idioma);
    return { texto, grados, calidad: medirCalidad(texto) };
  };

  let mejor = await intentar(0);
  // Una tabla apaisada leída de lado sale como basura con muchos caracteres. Una
  // página casi vacía (firmas, sellos) sale con pocos: esa no merece tres OCR más.
  if (mejor.calidad.indice < CALIDAD_PARA_GIRAR && mejor.texto.length >= 150) {
    // Las cuatro, porque el giro no siempre va hacia el mismo lado.
    for (const grados of [90, 270, 180]) {
      const intento = await intentar(grados);
      if (intento.calidad.buenas > mejor.calidad.buenas) mejor = intento;
    }
  }
  return mejor;
}

export interface OpcionesLectura {
  idioma: string;
  /** Procesos de Tesseract a la vez. Por defecto, los núcleos menos uno. */
  paralelo?: number;
  alAvanzar?: (hechas: number, total: number) => void;
}

export async function leerPaginas(pdf: DocumentoPdf, opciones: OpcionesLectura): Promise<PaginaLeida[]> {
  const numeros = Array.from({ length: pdf.paginas }, (_, i) => i + 1);
  const paralelo = opciones.paralelo ?? Math.max(1, Math.min(6, cpus().length - 1));
  let hechas = 0;

  return conLimite(numeros, paralelo, async (numero) => {
    const nativa = pdf.leer(numero);

    let origen: Origen;
    let grados = 0;
    let lineas: LineaPdf[];
    let calidad: Calidad;

    // La capa de texto se usa si la hay y es buena. Los depósitos del Registro
    // son, casi todos, una imagen por página con una capa de OCR encima que
    // pone el propio Registro, y esa capa suele ser excelente: 99 % de palabras
    // de diccionario, y con negritas. Rehacerla sería más lento y peor.
    //
    // Se rehace cuando no la hay o cuando no pasa el control: palabras pegadas
    // («ReíribucsóndelaAltaDirección») o basura con forma de texto, que es lo
    // que deja una tabla apaisada mal leída.
    const calidadCapa = medirCalidad(nativa.lineas.map((l) => l.texto).join("\n"));
    const capaUtilizable =
      nativa.caracteres >= 40 &&
      (!nativa.escaneada ||
        ((calidadCapa.indice >= CALIDAD_CAPA || calidadCapa.palabras < 20) &&
          !tienePalabrasPegadas(nativa.lineas)));

    if (capaUtilizable || !nativa.escaneada) {
      origen = "capa";
      lineas = nativa.lineas;
      calidad = calidadCapa;
    } else {
      origen = "ocr";
      const leida = await ocrConOrientacion(pdf, numero, opciones.idioma);
      grados = leida.grados;
      lineas = lineasDeOcr(leida.texto);
      calidad = leida.calidad;
    }

    const texto = lineas.map((l) => l.texto).join("\n");
    let tipo: TipoPagina = "contenido";
    if (texto.replace(/\s/g, "").length < 40) tipo = "vacia";
    else if (esFormulario(texto)) tipo = "formulario";
    else if (esIndice(lineas)) tipo = "indice";

    opciones.alAvanzar?.(++hechas, numeros.length);
    return { numero, tipo, origen, grados, lineas, calidad };
  });
}
