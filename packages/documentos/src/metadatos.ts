import { basename, dirname } from "node:path";

/**
 * NIF, ejercicio y razón social de un depósito.
 *
 * Lo que se pase por línea de órdenes manda. Lo que se infiere es un respaldo, y
 * si la inferencia contradice a lo que se ha pasado, se avisa: un documento
 * archivado con el NIF de otra empresa es exactamente el error que el filtro
 * por NIF no puede detectar después.
 */

const NIF = /\b([ABCDEFGHJNPQRSUVW])[-\s]?(\d{7})[-\s]?([0-9A-J])\b/g;
const NIF_EXACTO = /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/;

export interface Metadatos {
  nif?: string;
  ejercicio?: number;
  razonSocial?: string;
  avisos: string[];
}

function masFrecuente<T>(valores: readonly T[]): T | undefined {
  const cuenta = new Map<T, number>();
  for (const v of valores) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
  let mejor: T | undefined;
  let veces = 0;
  for (const [v, n] of cuenta) {
    if (n > veces) {
      mejor = v;
      veces = n;
    }
  }
  return mejor;
}

/**
 * El ejercicio sale de la fórmula con que se titulan memoria e informe de
 * gestión, «ejercicio anual terminado el 31 de diciembre de 2023», que se repite
 * en las cabeceras y siempre con el año en curso. Si no está, de los modelos
 * del Registro, que ponen «EJERCICIO 2023 (1) | EJERCICIO 2022 (2)»: el
 * corriente es el mayor de cada pareja.
 */
function inferirEjercicio(texto: string): number | undefined {
  const deTitulos = [
    ...texto.matchAll(
      /(?:terminado|cerrado|finalizado)\s+(?:el|a)\s+(?:31\s+de\s+diciembre\s+de\s+)?(\d{4})/gi,
    ),
  ].map((m) => Number(m[1]));
  const titulo = masFrecuente(deTitulos);
  if (titulo) return titulo;

  const parejas = [...texto.matchAll(/EJERCICIO\s+(\d{4})\D{0,40}EJERCICIO\s+(\d{4})/g)].map((m) =>
    Math.max(Number(m[1]), Number(m[2])),
  );
  return masFrecuente(parejas);
}

/** «MERCADONA, S.A.» — una línea corta en mayúsculas que acaba en forma social. */
function inferirRazonSocial(lineas: readonly string[]): string | undefined {
  const candidatas = lineas
    .map((l) => l.trim().replace(/\s+/g, " "))
    .filter((l) => l.length <= 60 && /^[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 ,.&'-]+\b(S\.?\s?A\.?\s?U?\.?|S\.?\s?L\.?\s?U?\.?)$/.test(l));
  return masFrecuente(candidatas);
}

export function inferirMetadatos(
  ruta: string,
  textosDePagina: readonly string[],
  dados: { nif?: string; ejercicio?: number; razonSocial?: string },
): Metadatos {
  const avisos: string[] = [];
  const texto = textosDePagina.join("\n");

  const nifsEnTexto = [...texto.toUpperCase().matchAll(NIF)].map((m) => `${m[1]}${m[2]}${m[3]}`);
  const nifTexto = masFrecuente(nifsEnTexto);
  const carpeta = basename(dirname(ruta)).toUpperCase();
  const nifCarpeta = NIF_EXACTO.test(carpeta) ? carpeta : undefined;

  const nif = dados.nif?.toUpperCase() ?? nifCarpeta ?? nifTexto;
  if (nif && nifTexto && nif !== nifTexto) {
    avisos.push(`El NIF indicado (${nif}) no es el que más aparece en el documento (${nifTexto}). Revísalo.`);
  }

  const ejercicioTexto = inferirEjercicio(texto);
  const ejercicio = dados.ejercicio ?? ejercicioTexto;
  if (dados.ejercicio && ejercicioTexto && dados.ejercicio !== ejercicioTexto) {
    avisos.push(`El ejercicio indicado (${dados.ejercicio}) no coincide con el del documento (${ejercicioTexto}).`);
  }

  const razonSocial = dados.razonSocial ?? inferirRazonSocial(texto.split("\n"));

  return {
    ...(nif ? { nif } : {}),
    ...(ejercicio ? { ejercicio } : {}),
    ...(razonSocial ? { razonSocial } : {}),
    avisos,
  };
}
