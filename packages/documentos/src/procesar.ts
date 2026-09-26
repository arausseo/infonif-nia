import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { estructurar, type TipoSeccion } from "./estructura.js";
import { inferirMetadatos } from "./metadatos.js";
import { idiomaOcr } from "./ocr.js";
import { trocear, type Pasaje } from "./pasajes.js";
import { leerPaginas, type PaginaLeida } from "./paginas.js";
import { abrirPdf } from "./pdf.js";
import { aBase64, DIMENSIONES, MODELO, textoParaVectorizar, vectorizar } from "./vectores.js";

/**
 * Un PDF de cuentas depositadas → el paquete que se sube al API.
 *
 * El contrato del paquete lo valida el API (`datos/documentos/paquete.ts`); si
 * cambia aquí, cambia allí.
 */

/** Por debajo de esto, una página se marca como dudosa en el informe. */
const CALIDAD_DUDOSA = 0.85;

export interface Paquete {
  formato: 1;
  modelo: string;
  dimensiones: number;
  documento: {
    id: string;
    nif: string;
    razonSocial?: string;
    ejercicio: number;
    origen: string;
    paginas: number;
    procesadoEn: string;
    calidad: {
      paginasConCapa: number;
      paginasOcr: number;
      paginasGiradas: number;
      paginasSaltadas: number;
      /** Solo sobre las páginas que se indexan. */
      calidadMedia: number;
      paginasDudosas: number[];
    };
    indice: Array<{
      seccion: TipoSeccion;
      numero?: number;
      titulo: string;
      paginaDesde: number;
      paginaHasta: number;
    }>;
  };
  pasajes: Array<Pasaje & { vector: string }>;
}

export interface Informe {
  paquete: Paquete;
  paginas: PaginaLeida[];
  avisos: string[];
  zonas: Array<{ tipo: string; desde: number; hasta: number }>;
  segundos: number;
}

export interface OpcionesProceso {
  nif?: string;
  ejercicio?: number;
  razonSocial?: string;
  paralelo?: number;
  /**
   * Carpeta donde guardar las páginas ya leídas. Leer (sobre todo el OCR) es lo
   * lento; estructurar y trocear es inmediato. Con caché, ajustar el detector y
   * volver a procesar no repite el OCR. Contiene el texto de las cuentas: va
   * dentro de `salida/`, que no se versiona.
   */
  cache?: string;
  registrar?: (mensaje: string) => void;
}

export async function procesarPdf(ruta: string, opciones: OpcionesProceso = {}): Promise<Informe> {
  const inicio = performance.now();
  const registrar = opciones.registrar ?? (() => undefined);
  const pdf = abrirPdf(readFileSync(ruta));
  const idioma = await idiomaOcr();

  registrar(`${basename(ruta)}: ${pdf.paginas} páginas, OCR en «${idioma}»`);
  const { size, mtimeMs } = statSync(ruta);
  const enCache = opciones.cache
    ? resolve(opciones.cache, `${basename(ruta, extname(ruta))}-${size}-${Math.round(mtimeMs)}.json`)
    : undefined;
  let ultimoAviso = 0;
  const paginas: PaginaLeida[] = enCache && existsSync(enCache)
    ? (JSON.parse(readFileSync(enCache, "utf8")) as PaginaLeida[])
    : await leerPaginas(pdf, {
    idioma,
    ...(opciones.paralelo ? { paralelo: opciones.paralelo } : {}),
    alAvanzar: (hechas, total) => {
      const ahora = performance.now();
      if (hechas === total || ahora - ultimoAviso > 5_000) {
        ultimoAviso = ahora;
        registrar(`  páginas ${hechas}/${total}`);
      }
    },
  });
  if (enCache && !existsSync(enCache)) {
    mkdirSync(opciones.cache!, { recursive: true });
    writeFileSync(enCache, JSON.stringify(paginas));
  }

  const meta = inferirMetadatos(
    ruta,
    paginas.map((p) => p.lineas.map((l) => l.texto).join("\n")),
    {
      ...(opciones.nif ? { nif: opciones.nif } : {}),
      ...(opciones.ejercicio ? { ejercicio: opciones.ejercicio } : {}),
      ...(opciones.razonSocial ? { razonSocial: opciones.razonSocial } : {}),
    },
  );
  if (!meta.nif) throw new Error("No se ha podido saber el NIF del documento. Pásalo con --nif.");
  if (!meta.ejercicio) throw new Error("No se ha podido saber el ejercicio. Pásalo con --ejercicio.");

  const { secciones, zonas } = estructurar(paginas);
  const pasajes = secciones.flatMap(trocear);

  registrar(`  ${secciones.length} secciones, ${pasajes.length} pasajes; vectorizando…`);
  const vectores = await vectorizar(pasajes.map((p) => textoParaVectorizar(p, meta.ejercicio)));

  const indexadas = paginas.filter((p) => p.tipo === "contenido");
  const calidadMedia =
    indexadas.length === 0 ? 0 : indexadas.reduce((s, p) => s + p.calidad.indice, 0) / indexadas.length;

  const paquete: Paquete = {
    formato: 1,
    modelo: MODELO,
    dimensiones: DIMENSIONES,
    documento: {
      id: basename(ruta, extname(ruta)),
      nif: meta.nif,
      ...(meta.razonSocial ? { razonSocial: meta.razonSocial } : {}),
      ejercicio: meta.ejercicio,
      origen: basename(ruta),
      paginas: pdf.paginas,
      procesadoEn: new Date().toISOString(),
      calidad: {
        paginasConCapa: paginas.filter((p) => p.origen === "capa").length,
        paginasOcr: paginas.filter((p) => p.origen === "ocr").length,
        paginasGiradas: paginas.filter((p) => p.grados !== 0).length,
        paginasSaltadas: paginas.length - indexadas.length,
        calidadMedia: Math.round(calidadMedia * 1000) / 1000,
        paginasDudosas: indexadas.filter((p) => p.calidad.indice < CALIDAD_DUDOSA).map((p) => p.numero),
      },
      indice: secciones.map((s) => {
        const paginasSeccion = s.lineas.map((l) => l.pagina);
        return {
          seccion: s.tipo,
          ...(s.numero !== undefined ? { numero: s.numero } : {}),
          titulo: s.titulo,
          paginaDesde: Math.min(...paginasSeccion),
          paginaHasta: Math.max(...paginasSeccion),
        };
      }).filter((s) => Number.isFinite(s.paginaDesde)),
    },
    pasajes: pasajes.map((p, i) => ({ ...p, vector: aBase64(vectores[i]!) })),
  };

  return {
    paquete,
    paginas,
    avisos: meta.avisos,
    zonas,
    segundos: Math.round((performance.now() - inicio) / 1000),
  };
}
