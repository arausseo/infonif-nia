/**
 * Utilidades de texto compartidas por el detector, la métrica de calidad y el
 * troceado. Todas puras.
 */

/**
 * Forma comparable de un título: minúsculas, sin acentos y **solo letras**.
 *
 * Quitar también los espacios no es un capricho. Las capas de texto de estos PDF
 * los pierden o los multiplican a su antojo —«Situaciónfiscal», «A r r en d a m
 * i e n t o s»— y así las tres versiones de un mismo título se comparan igual.
 */
export function llave(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z]/g, "");
}

/**
 * Parecido entre dos cadenas, de 0 a 1, con el algoritmo de Ratcliff/Obershelp.
 *
 * Es el mismo que `difflib.SequenceMatcher.ratio()` de Python, con el que se
 * calibraron los umbrales del detector (0,8 y 0,9) sobre documentos reales. Con
 * otra medida —Levenshtein, por ejemplo— los mismos umbrales cortarían en otro
 * sitio, y habría que volver a calibrarlos.
 */
export function parecido(a: string, b: string): number {
  const total = a.length + b.length;
  if (total === 0) return 1;
  return (2 * coincidencias(a, b)) / total;
}

/** Caracteres en común: la subcadena común más larga, y recursivamente a cada lado. */
function coincidencias(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;

  let mejor = 0;
  let enA = 0;
  let enB = 0;
  // Programación dinámica por filas: longitud del sufijo común que acaba en (i, j).
  let anterior = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const actual = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        const largo = (anterior[j - 1] ?? 0) + 1;
        actual[j] = largo;
        if (largo > mejor) {
          mejor = largo;
          enA = i - largo;
          enB = j - largo;
        }
      }
    }
    anterior = actual;
  }
  if (mejor === 0) return 0;

  return (
    mejor +
    coincidencias(a.slice(0, enA), b.slice(0, enB)) +
    coincidencias(a.slice(enA + mejor), b.slice(enB + mejor))
  );
}

/** Palabras de un texto: secuencias de letras, en minúsculas. Conserva los acentos. */
export function palabras(texto: string): string[] {
  return texto.toLowerCase().match(/\p{L}+/gu) ?? [];
}
