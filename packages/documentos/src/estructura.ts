import { apartadoAuditoria } from "./canonicas.js";
import { detectarApartadosNumerados, detectarNotas, type Encabezado, type Linea } from "./notas.js";
import type { PaginaLeida } from "./paginas.js";
import { llave } from "./texto.js";
import { tituloLegible } from "./titulos.js";

/**
 * De páginas sueltas a secciones con sentido: el informe de auditoría por
 * apartados, la memoria por notas y el informe de gestión por puntos.
 *
 * El orden de las partes cambia de un depósito a otro —Endesa pone la
 * auditoría delante, Mercadona detrás—, así que no se supone: cada parte
 * empieza donde aparece su título y dura hasta que aparece el de otra.
 */

export type TipoSeccion = "auditoria" | "memoria" | "gestion";

export interface LineaSeccion {
  pagina: number;
  texto: string;
  finBloque: boolean;
}

export interface Seccion {
  tipo: TipoSeccion;
  /** Número de nota o de apartado, si el documento los numera. */
  numero?: number;
  titulo: string;
  lineas: LineaSeccion[];
}

interface LineaEnPagina extends LineaSeccion {
  senal: boolean;
}

// ─── Zonas ────────────────────────────────────────────────────────────────────

/**
 * Las partes de un depósito. `estados` son el balance, la cuenta de resultados
 * y demás estados en el formato de la empresa: sus cifras ya llegan por API y
 * trocear tablas solo mete ruido, así que se saltan como los formularios.
 */
export type TipoZona = TipoSeccion | "estados" | "otros";

const LINEAS_CABECERA = 8;

/** Proporción de letras en mayúscula. Los títulos de parte suelen ir en versales. */
function enVersales(texto: string): boolean {
  const letras = texto.match(/\p{L}/gu) ?? [];
  if (letras.length < 6) return false;
  return letras.filter((l) => l === l.toUpperCase() && l !== l.toLowerCase()).length / letras.length > 0.7;
}

// Al principio de la línea: como cabecera de columnas de una tabla («Balance de
// Situación | Cuenta de Pérdidas y Ganancias») no abre nada.
const ESTADOS =
  /^(BALANCES?(\s+DE\s+SITUACI[OÓ]N)?(\s+(AL|A)\s+31\b|\s*$)|CUENTAS?\s+DE\s+P[EÉ]RDIDAS\s+Y\s+GANANCIAS|ESTADOS?\s+(TOTAL\s+)?DE\s+CAMBIOS\s+EN\s+EL\s+PATRIMONIO|ESTADOS?\s+DE\s+FLUJOS\s+DE\s+EFECTIVO|ESTADOS?\s+DE\s+INGRESOS\s+Y\s+GASTOS\s+RECONOCIDOS)/i;

/**
 * Si la página abre una parte. Solo cuentan las primeras líneas y con forma de
 * título —en versales, o empezando la línea—, porque todas estas expresiones
 * salen también en mitad de un párrafo: el auditor escribe «hemos auditado el
 * balance, la cuenta de pérdidas y ganancias…» en su primera página.
 */
function inicioDeZona(pagina: PaginaLeida): Exclude<TipoZona, "otros"> | undefined {
  for (const linea of pagina.lineas.slice(0, LINEAS_CABECERA)) {
    const texto = linea.texto.trim();
    if (texto.length > 120) continue;
    const titulo = enVersales(texto);
    // El OCR se come a veces la «I» inicial: la auditoría se admite en minúscula.
    if (/^informe\s+de\s+auditor[ií]a\b/i.test(texto) || (titulo && /INFORME\s+DE\s+AUDITOR[IÍ]A/i.test(texto))) {
      return "auditoria";
    }
    if (/^Informe\s+de\s+Gesti[oó]n\b/i.test(texto) || (titulo && /INFORME\s+DE\s+GESTI[OÓ]N/i.test(texto))) {
      return "gestion";
    }
    if ((titulo || /^(Balance|Cuenta|Estado)/.test(texto)) && ESTADOS.test(texto)) return "estados";
    if (/^Memoria\b/.test(texto) || (titulo && /\bMEMORIA\b/.test(texto))) return "memoria";
  }
  // La opinión del auditor abre su informe aunque la portada del informe esté
  // en otra página o no se haya leído.
  for (const linea of pagina.lineas) {
    if (/^(opini[oó]n(\s+con\s+salvedades|\s+desfavorable)?|denegaci[oó]n\s+de\s+opini[oó]n)\.?$/i.test(linea.texto.trim())) {
      return "auditoria";
    }
  }
  return undefined;
}

// ─── Cabeceras y pies repetidos ───────────────────────────────────────────────

/**
 * Las líneas que se repiten arriba o abajo en muchas páginas: el nombre de la
 * empresa, «Memoria del ejercicio 2023», el número de página. Son ruido en
 * cada pasaje y, peor, se parecen a todas las preguntas.
 */
function repetidas(paginas: readonly PaginaLeida[]): Set<string> {
  const cuenta = new Map<string, number>();
  for (const p of paginas) {
    const extremos = [...p.lineas.slice(0, 3), ...p.lineas.slice(-3)];
    const vistas = new Set(extremos.map((l) => llave(l.texto)).filter((k) => k.length >= 6));
    for (const k of vistas) cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
  }
  const minimo = Math.max(3, Math.ceil(paginas.length * 0.2));
  return new Set([...cuenta].filter(([, n]) => n >= minimo).map(([k]) => k));
}

function esNumeroDePagina(texto: string): boolean {
  return /^[-–—\s]*\d{1,3}[-–—\s]*$/.test(texto) || /^p[aá]gina\s+\d+(\s+de\s+\d+)?$/i.test(texto);
}

// ─── Señal tipográfica ────────────────────────────────────────────────────────

/** El cuerpo de texto del documento: el tamaño que más caracteres lleva. */
function cuerpoDeTexto(paginas: readonly PaginaLeida[]): number {
  const porTamano = new Map<number, number>();
  for (const p of paginas) {
    if (p.origen !== "capa") continue;
    for (const l of p.lineas) porTamano.set(l.tamano, (porTamano.get(l.tamano) ?? 0) + l.texto.length);
  }
  let mejor = 0;
  let cuerpo = 0;
  for (const [tamano, caracteres] of porTamano) {
    if (caracteres > mejor) {
      mejor = caracteres;
      cuerpo = tamano;
    }
  }
  return cuerpo;
}

function lineasConSenal(pagina: PaginaLeida, cuerpo: number, quitar: Set<string>): LineaEnPagina[] {
  // Sin tipografía que exigir: en el OCR no la hay, y una página nativa sin una
  // sola negrita tampoco la tiene. Ahí mandan el ancla canónica y la secuencia.
  const sinTipografia = pagina.origen === "ocr" || !pagina.lineas.some((l) => l.negrita);
  const ultimas = pagina.lineas.length - 3;

  return pagina.lineas
    .filter((l, i) => {
      const extremo = i < 3 || i >= ultimas;
      if (!extremo) return true;
      return !quitar.has(llave(l.texto)) && !esNumeroDePagina(l.texto);
    })
    .map((l) => ({
      pagina: pagina.numero,
      texto: l.texto,
      finBloque: l.finBloque,
      senal:
        sinTipografia ||
        l.negrita ||
        l.tamano > cuerpo + 0.8 ||
        (l.texto === l.texto.toUpperCase() && /\p{L}/u.test(l.texto) && l.texto.length > 8),
    }));
}

// ─── Secciones ────────────────────────────────────────────────────────────────

function cortarPorEncabezados(
  tipo: TipoSeccion,
  lineas: readonly LineaEnPagina[],
  encabezados: readonly Encabezado[],
  tituloSinEstructura: string,
  conservarPreambulo: boolean,
): Seccion[] {
  const limpiar = (ls: readonly LineaEnPagina[]): LineaSeccion[] =>
    ls.map(({ pagina, texto, finBloque }) => ({ pagina, texto, finBloque }));

  if (encabezados.length === 0) {
    return lineas.length > 0 ? [{ tipo, titulo: tituloSinEstructura, lineas: limpiar(lineas) }] : [];
  }

  const secciones: Seccion[] = [];
  const primero = encabezados[0]!;
  if (conservarPreambulo && primero.desde > 0) {
    secciones.push({ tipo, titulo: tituloSinEstructura, lineas: limpiar(lineas.slice(0, primero.desde)) });
  }
  encabezados.forEach((e, i) => {
    const fin = encabezados[i + 1]?.desde ?? lineas.length;
    secciones.push({
      tipo,
      numero: e.numero,
      titulo: tituloLegible(e.titulo),
      lineas: limpiar(lineas.slice(e.hasta + 1, fin)),
    });
  });
  return secciones;
}

function seccionesDeAuditoria(lineas: readonly LineaEnPagina[]): Seccion[] {
  const encabezados: Encabezado[] = [];
  lineas.forEach((l, i) => {
    const apartado = apartadoAuditoria(l.texto);
    if (apartado) {
      encabezados.push({ desde: i, hasta: i, pagina: l.pagina, numero: 0, titulo: apartado, canonica: apartado });
    }
  });
  // Sin número: los apartados de auditoría no se numeran.
  return cortarPorEncabezados("auditoria", lineas, encabezados, "Informe de auditoría", true).map(
    ({ numero: _numero, ...resto }) => resto,
  );
}

export interface Estructura {
  secciones: Seccion[];
  zonas: Array<{ tipo: TipoZona; desde: number; hasta: number }>;
}

const aLinea = (l: LineaEnPagina): Linea => ({ pagina: l.pagina, senal: l.senal, texto: l.texto });

/**
 * La memoria no se localiza por su título, sino por sus notas.
 *
 * El título cambia de una empresa a otra («Memoria del ejercicio», «Repsol
 * Petróleo, S.A. — Memoria…», o ninguno), y las notas no: la nota 1 es la
 * actividad y las siguientes casan con el PGC. El detector se calibró así,
 * sobre el documento entero, y así acierta 148 de 149. La memoria va desde la
 * nota 1 hasta que otra parte (auditoría, gestión, estados) abre página
 * después de la última nota.
 */
function rangoDeMemoria(
  contenido: readonly PaginaLeida[],
  cuerpo: number,
  marcas: ReadonlyMap<number, Exclude<TipoZona, "otros">>,
): { desde: number; hasta: number } | undefined {
  const notas = detectarNotas(contenido.flatMap((p) => lineasConSenal(p, cuerpo, new Set())).map(aLinea));
  if (notas.length < 2) return undefined;
  const desde = notas[0]!.pagina;
  const ultima = notas.at(-1)!.pagina;
  let hasta = contenido.at(-1)!.numero;
  // Solo la cierra la auditoría o el informe de gestión. Un «estados» no: dentro
  // de la memoria hay tablas con títulos de estado (Repsol mete los balances de
  // su actividad eléctrica en una nota), y si se escapa alguna nota del final,
  // cortar ahí se llevaría por delante las que faltan. Meter unas páginas de
  // tablas en la última nota cuesta poco; perder notas cuesta mucho.
  for (const p of contenido) {
    const marca = marcas.get(p.numero);
    if (p.numero > ultima && (marca === "auditoria" || marca === "gestion")) {
      hasta = p.numero - 1;
      break;
    }
  }
  return { desde, hasta };
}

export function estructurar(paginas: readonly PaginaLeida[]): Estructura {
  const contenido = paginas.filter((p) => p.tipo === "contenido");
  const cuerpo = cuerpoDeTexto(paginas);

  const marcas = new Map<number, Exclude<TipoZona, "otros">>();
  for (const p of contenido) {
    const marca = inicioDeZona(p);
    if (marca) marcas.set(p.numero, marca);
  }
  const memoria = rangoDeMemoria(contenido, cuerpo, marcas);

  // Cada página: memoria si cae en su rango; si no, la de la última parte que
  // abrió página. Sin notas detectadas, la memoria se reconoce por su título.
  const porZona = new Map<TipoZona, PaginaLeida[]>();
  const zonas: Estructura["zonas"] = [];
  let actual: TipoZona = "otros";
  for (const p of contenido) {
    let zona: TipoZona;
    if (memoria && p.numero >= memoria.desde && p.numero <= memoria.hasta) {
      zona = "memoria";
      actual = "otros";
    } else {
      const marca = marcas.get(p.numero);
      if (marca && (marca !== "memoria" || !memoria)) actual = marca;
      zona = actual;
    }
    const ultima = zonas.at(-1);
    if (ultima?.tipo === zona) ultima.hasta = p.numero;
    else zonas.push({ tipo: zona, desde: p.numero, hasta: p.numero });
    porZona.set(zona, [...(porZona.get(zona) ?? []), p]);
  }

  const secciones: Seccion[] = [];
  for (const tipo of ["auditoria", "memoria", "gestion"] as const) {
    const paginasZona = porZona.get(tipo);
    if (!paginasZona) continue;
    const quitar = repetidas(paginasZona);
    const lineas = paginasZona.flatMap((p) => lineasConSenal(p, cuerpo, quitar));

    if (tipo === "auditoria") {
      secciones.push(...seccionesDeAuditoria(lineas));
    } else if (tipo === "memoria") {
      // Lo de antes de la nota 1 es la portada de la memoria: fuera.
      secciones.push(...cortarPorEncabezados("memoria", lineas, detectarNotas(lineas.map(aLinea)), "Memoria", false));
    } else {
      const apartados = detectarApartadosNumerados(lineas.map(aLinea));
      secciones.push(...cortarPorEncabezados("gestion", lineas, apartados, "Informe de gestión", false));
    }
  }

  return { secciones, zonas };
}
