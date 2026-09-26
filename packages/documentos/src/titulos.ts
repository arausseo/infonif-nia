import { cargarDiccionario } from "./calidad.js";

/**
 * Títulos legibles para la cita.
 *
 * El título es lo que el usuario lee en la respuesta —«según la nota 9,
 * Inversiones financieras»—, así que tiene que estar bien escrito aunque la
 * capa de texto no lo esté. Dos defectos reales:
 *
 * - **Letras espaciadas.** La tipografía de los títulos de Mercadona sale en la
 *   capa como «A c tiv id a d de la so cieda d». Se reconstruye con el
 *   diccionario: se quitan los espacios y se vuelve a partir en palabras.
 * - **Todo en mayúsculas.** «FONDOS PROPIOS» pasa a «Fondos propios».
 */

const COMUNES = new Set([
  "a", "al", "con", "de", "del", "e", "el", "en", "la", "las", "lo", "los",
  "o", "otra", "otras", "otros", "para", "por", "que", "se", "sobre", "su", "sus", "u", "y",
]);

/** Tokens de una o dos letras que no son palabras de verdad: la huella del espaciado. */
export function estaEspaciado(texto: string): boolean {
  const tokens = texto.split(/\s+/).map((t) => t.replace(/[^\p{L}]/gu, "")).filter(Boolean);
  const raros = tokens.filter((t) => t.length <= 2 && !COMUNES.has(t.toLowerCase()));
  return raros.length >= 1 && tokens.length >= 3;
}

/**
 * Vuelve a partir en palabras un texto sin espacios, con el menor número de
 * palabras del diccionario. Si alguna parte no se puede cubrir, devuelve
 * `undefined`: mejor el título feo que uno inventado.
 */
export function segmentar(letras: string): string[] | undefined {
  const dic = cargarDiccionario();
  const esPalabra = (p: string) => COMUNES.has(p) || (p.length >= 4 && dic.has(p));
  const n = letras.length;
  const mejor: Array<{ palabras: number; desde: number } | undefined> = [{ palabras: 0, desde: 0 }];
  for (let fin = 1; fin <= n; fin++) {
    for (let inicio = Math.max(0, fin - 25); inicio < fin; inicio++) {
      const previo = mejor[inicio];
      if (!previo || !esPalabra(letras.slice(inicio, fin))) continue;
      const candidato = { palabras: previo.palabras + 1, desde: inicio };
      if (!mejor[fin] || candidato.palabras < mejor[fin]!.palabras) mejor[fin] = candidato;
    }
  }
  if (!mejor[n]) return undefined;
  const palabras: string[] = [];
  for (let fin = n; fin > 0; fin = mejor[fin]!.desde) palabras.unshift(letras.slice(mejor[fin]!.desde, fin));
  return palabras;
}

function aFrase(texto: string): string {
  const minusculas = texto.toLowerCase();
  return minusculas.charAt(0).toUpperCase() + minusculas.slice(1);
}

export function tituloLegible(titulo: string): string {
  let texto = titulo.replace(/\s+/g, " ").replace(/[.:\s]+$/, "").trim();
  if (estaEspaciado(texto)) {
    const palabras = segmentar(texto.toLowerCase().replace(/[^\p{L}]/gu, ""));
    if (palabras) texto = palabras.join(" ");
  }
  const letras = texto.replace(/[^\p{L}]/gu, "");
  if (letras.length > 3 && letras === letras.toUpperCase()) return aFrase(texto);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
