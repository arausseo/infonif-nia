import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { palabras } from "./texto.js";

/**
 * Cuánto se puede fiar uno del texto de una página.
 *
 * El OCR no avisa cuando se equivoca: devuelve texto igual, y el embedding lo
 * digiere sin quejarse. Esta métrica es la que decide si una página se gira, se
 * marca como dudosa o se descarta.
 *
 * Una palabra cuenta como buena si está en el diccionario de dominio —4.600
 * palabras sacadas del texto nativo de cuentas depositadas— o, si no está, si
 * al menos tiene forma de palabra: mayúsculas coherentes, alguna vocal y sin
 * rachas imposibles de consonantes. Lo segundo evita castigar a una empresa
 * por usar un vocabulario que el diccionario no recoge; lo primero es lo que
 * separa el texto bueno de la basura con forma de texto.
 */

const aqui = dirname(fileURLToPath(import.meta.url));
let diccionario: Set<string> | undefined;

export function cargarDiccionario(): Set<string> {
  diccionario ??= new Set(
    readFileSync(resolve(aqui, "../recursos/diccionario.txt"), "utf8")
      .split(/\r?\n/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean),
  );
  return diccionario;
}

/** Forma de palabra: «deterioro», «Deterioro» y «DETERIORO», sí; «DerIVadOS», no. */
function tieneFormaDePalabra(original: string): boolean {
  const casoCoherente =
    original === original.toLowerCase() ||
    original === original.toUpperCase() ||
    original === original[0] + original.slice(1).toLowerCase();
  if (!casoCoherente) return false;
  const plano = original.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return /[aeiou]/.test(plano) && !/[bcdfghjklmnñpqrstvwxyz]{4,}/.test(plano) && !/(.)\1\1/.test(plano);
}

export interface Calidad {
  /** Palabras de cuatro letras o más. Por debajo de ~15, el cociente no dice mucho. */
  palabras: number;
  buenas: number;
  /** buenas / palabras, o 0 si no hay palabras. */
  indice: number;
  /** Solo las del diccionario: es la medida estricta, la de §8.2 del documento. */
  enDiccionario: number;
}

export function medirCalidad(texto: string): Calidad {
  const dic = cargarDiccionario();
  const originales = texto.match(/\p{L}+/gu) ?? [];
  let total = 0;
  let buenas = 0;
  let enDiccionario = 0;
  for (const original of originales) {
    if (original.length < 4) continue;
    total++;
    const p = palabras(original)[0] ?? "";
    if (dic.has(p)) {
      enDiccionario++;
      buenas++;
    } else if (tieneFormaDePalabra(original)) {
      buenas++;
    }
  }
  return { palabras: total, buenas, indice: total === 0 ? 0 : buenas / total, enDiccionario };
}
