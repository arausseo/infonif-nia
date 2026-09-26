import { claveNota, notaCanonica } from "./canonicas.js";
import { llave } from "./texto.js";

/**
 * Detector de las notas de la memoria.
 *
 * Calibrado sobre siete memorias reales —cuatro con texto nativo, un híbrido y
 * dos escaneadas— donde encuentra 148 de 149 notas (docs/BASE-CONOCIMIENTO.md
 * §8.3). Cada regla de aquí existe porque sin ella se rompía un documento
 * concreto; los tests reproducen esos casos.
 */

export interface Linea {
  pagina: number;
  /**
   * Si la línea tiene pinta tipográfica de título: negrita, cuerpo mayor o
   * versales. En páginas de OCR no hay tipografía y se pone a `true`: ahí las
   * que mandan son las demás reglas.
   */
  senal: boolean;
  texto: string;
}

export interface Encabezado {
  /** Índice de la primera línea del encabezado en la lista de entrada. */
  desde: number;
  /** Índice de la última: es otra si el número y el título venían separados. */
  hasta: number;
  pagina: number;
  numero: number;
  /** El título tal como lo escribe el documento. */
  titulo: string;
  /** El del PGC con el que casó, o `undefined` si es una nota propia de la empresa. */
  canonica: string | undefined;
}

const LETRA = /^[A-Za-zÁÉÍÓÚÑáéíóúñ]/;

/**
 * Número, separador y título, y nada más en la línea.
 *
 * Admite hasta dos signos de ruido delante del número: la capa de OCR de un
 * escaneo trae cosas como «*12.Deudores». Y el separador puede ser coma o
 * punto y coma, que es como el OCR lee a veces el punto («3, Regulación
 * sectorial»). La raya de «11. — INVERSIONES…» (Repsol) es decoración: se
 * admite y no cuenta para el marcador.
 */
const NUMERADA =
  /^\s*[^\p{L}\p{N}_\s]{0,2}\s*(?<n>\d{1,2})(?<sep>[\s.,;\-–—)]*)(?<tit>[A-Za-zÁÉÍÓÚÑáéíóúñ].{2,90}?)\s*[.:]?\s*$/u;

const SOLO_NUMERO = /^\s*(\d{1,2})\s*[.\-)]*\s*$/;

/**
 * «45» leído donde ponía «15»: dos cifras, la de las decenas distinta y la de
 * las unidades igual, y por encima de lo esperado.
 *
 * Solo las decenas. Un «13» donde se esperaba «11» no es un dígito mal leído:
 * es que faltan dos notas. Tratarlo como error lo renumeraba a 11, y toda la
 * memoria de Repsol 2022 salía desplazada desde ahí.
 */
function unDigitoMalLeido(n: number, esperado: number): boolean {
  const a = String(n);
  const b = String(esperado);
  if (n <= esperado || a.length !== 2 || b.length !== 2) return false;
  return a[0] !== b[0] && a[1] === b[1];
}

interface Candidata {
  desde: number;
  hasta: number;
  pagina: number;
  senal: boolean;
  texto: string;
}

/**
 * Une «2.» suelto con el título de la línea siguiente.
 *
 * Solo si están en la misma página, la siguiente empieza por letra y —donde hay
 * tipografía— es ella la que lleva la señal. Sin esas condiciones, un número de
 * página o una celda de tabla se tragaba la línea de después («17» + «18.
 * Situación fiscal» → «17. 18. …») y cortaba la secuencia.
 */
function unirNumerosSueltos(lineas: readonly Linea[]): Candidata[] {
  const salida: Candidata[] = [];
  for (let i = 0; i < lineas.length; i++) {
    const actual = lineas[i]!;
    const siguiente = lineas[i + 1];
    const suelto = SOLO_NUMERO.exec(actual.texto);
    if (
      suelto &&
      siguiente &&
      siguiente.pagina === actual.pagina &&
      LETRA.test(siguiente.texto) &&
      siguiente.texto.length < 90 &&
      siguiente.senal
    ) {
      salida.push({
        desde: i,
        hasta: i + 1,
        pagina: actual.pagina,
        senal: siguiente.senal,
        texto: `${suelto[1]}. ${siguiente.texto}`,
      });
      i++;
      continue;
    }
    salida.push({ desde: i, hasta: i, pagina: actual.pagina, senal: actual.senal, texto: actual.texto });
  }
  return salida;
}

/**
 * Tres encabezados seguidos sin una línea de contenido entre ellos no son notas:
 * son un índice. El de Repsol numera «(1) ACTIVIDAD DE LA EMPRESA» y pone las
 * páginas en otra columna, así que no hay puntos de relleno ni número al final
 * que lo delaten; lo delata que no tiene texto entre título y título. Sin esta
 * regla, el índice se comía la secuencia entera y la memoria real no casaba.
 */
function cierraUnIndice(previos: readonly Encabezado[], actual: Candidata): boolean {
  const ultimo = previos.at(-1);
  const penultimo = previos.at(-2);
  if (!ultimo || !penultimo) return false;
  return actual.desde - ultimo.hasta <= 1 && ultimo.desde - penultimo.hasta <= 1;
}

export function detectarNotas(lineas: readonly Linea[]): Encabezado[] {
  const notas: Encabezado[] = [];
  const vistas = new Set<string>();
  let ultimo = 0;
  let marcador: string | undefined;

  for (const c of unirNumerosSueltos(lineas)) {
    // Índices: «4. Normas de registro y valoración ........ 12».
    if (c.texto.includes("...") || c.texto.includes(". .")) continue;
    if (!c.senal) continue;

    const m = NUMERADA.exec(c.texto);
    if (!m?.groups) continue;
    const titulo = m.groups.tit!.trim();
    let n = Number(m.groups.n);
    const sep = m.groups.sep!.replace(/[\s–—]+/g, "").replace(/[,;]/g, ".");

    const coincidencia = notaCanonica(titulo, vistas);
    const { parecido } = coincidencia;
    let { canonica } = coincidencia;

    // La puerta: la memoria empieza en la nota 1 y la nota 1 es la actividad.
    // De ella se aprende cómo numera ESTE documento (`1.`, `1.-`, `1)`), y a
    // partir de ahí se exige. Es lo que deja fuera las sublistas.
    if (marcador === undefined) {
      if (n !== 1 || !claveNota(titulo).startsWith("actividad")) continue;
      marcador = sep;
      canonica = "Actividad de la empresa";
    } else if (sep !== marcador) {
      continue;
    }

    // Una nota propia aceptada por encajar en la secuencia cede su sitio si
    // luego aparece la canónica con el mismo número. En Endesa 2023 un apartado
    // de la regulación sectorial, «4. Una Administración para el siglo XXI»,
    // ocupaba el hueco de «4. Aplicación de resultados».
    const anterior = notas.at(-1);
    if (
      n === ultimo &&
      anterior?.canonica === undefined &&
      canonica !== undefined &&
      parecido >= 0.9 &&
      llave(titulo).startsWith(llave(canonica).slice(0, 12))
    ) {
      notas[notas.length - 1] = { desde: c.desde, hasta: c.hasta, pagina: c.pagina, numero: n, titulo, canonica };
      vistas.add(canonica);
      continue;
    }

    if (n !== ultimo + 1) {
      const canonicaFirme = canonica !== undefined && parecido >= 0.9;
      // Un salto de una o dos notas con título que EMPIEZA como uno canónico son
      // notas que no se han leído: se respeta la numeración del documento y
      // queda el hueco. «Clasificación de los activos financieros» contiene el
      // canónico, pero es un apartado de la nota 5, no la nota 7; «Operaciones y
      // saldos con partes vinculadas» (Repsol) sí es la nota de vinculadas.
      if (
        n > ultimo + 1 &&
        n <= ultimo + 3 &&
        canonica !== undefined &&
        parecido >= 0.85 &&
        llave(titulo).slice(0, 8) === llave(canonica).slice(0, 8)
      ) {
        // se acepta con su número
      } else if (unDigitoMalLeido(n, ultimo + 1) && canonicaFirme) {
        n = ultimo + 1;
      } else {
        continue;
      }
    }

    if (canonica === undefined) {
      // Nota propia de la empresa, fuera del PGC: se admite si parece un título
      // de verdad. Una sola palabra genérica («Total», «Otros») es una fila de
      // tabla, no una nota.
      if (titulo.split(/\s+/).length < 2) continue;
    } else {
      vistas.add(canonica);
    }

    if (cierraUnIndice(notas, c)) {
      // Todo lo aceptado era el índice: se empieza de cero, y la puerta de la
      // nota 1 dejará pasar las entradas que le quedan al índice.
      notas.length = 0;
      vistas.clear();
      ultimo = 0;
      marcador = undefined;
      continue;
    }
    notas.push({ desde: c.desde, hasta: c.hasta, pagina: c.pagina, numero: n, titulo, canonica });
    ultimo = n;
  }

  return notas;
}

/**
 * Detector genérico de apartados numerados, para el informe de gestión.
 *
 * Mismas reglas de marcador y secuencia que la memoria, pero sin ancla
 * canónica: cada empresa titula su informe de gestión como quiere. Por eso es
 * más estricto —secuencia exacta, sin tolerancias— y por eso, si encuentra
 * menos de dos apartados, se da por no encontrado y el informe se trocea
 * entero.
 */
export function detectarApartadosNumerados(lineas: readonly Linea[]): Encabezado[] {
  const apartados: Encabezado[] = [];
  let ultimo = 0;
  let marcador: string | undefined;

  for (const c of unirNumerosSueltos(lineas)) {
    if (c.texto.includes("...") || c.texto.includes(". .")) continue;
    if (!c.senal) continue;
    const m = NUMERADA.exec(c.texto);
    if (!m?.groups) continue;
    const titulo = m.groups.tit!.trim();
    const n = Number(m.groups.n);
    const sep = m.groups.sep!.replace(/[\s–—]+/g, "").replace(/[,;]/g, ".");
    if (titulo.split(/\s+/).length < 2) continue;

    if (marcador === undefined) {
      if (n !== 1) continue;
      marcador = sep;
    } else if (sep !== marcador) {
      continue;
    }
    if (n !== ultimo + 1) continue;
    if (cierraUnIndice(apartados, c)) {
      apartados.length = 0;
      ultimo = 0;
      marcador = undefined;
      continue;
    }

    apartados.push({ desde: c.desde, hasta: c.hasta, pagina: c.pagina, numero: n, titulo, canonica: undefined });
    ultimo = n;
  }

  return apartados.length >= 2 ? apartados : [];
}
