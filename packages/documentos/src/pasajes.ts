import type { LineaSeccion, Seccion, TipoSeccion } from "./estructura.js";

/**
 * De sección a pasajes del tamaño que sirve para buscar.
 *
 * Una nota entera es demasiado para un vector —la de instrumentos financieros
 * ocupa diez páginas— y un párrafo suelto es demasiado poco. Se trocea por
 * párrafos, sin partir nunca uno por la mitad salvo que sea enorme, y cada
 * pasaje lleva la sección y las páginas de donde sale: eso es la cita.
 */

export interface Pasaje {
  seccion: TipoSeccion;
  numero?: number;
  titulo: string;
  paginaDesde: number;
  paginaHasta: number;
  texto: string;
}

interface Parrafo {
  texto: string;
  desde: number;
  hasta: number;
}

const OBJETIVO = 1_200;
const MAXIMO = 1_800;
const MINIMO = 40;

/**
 * Deshace la confusión más común del OCR dentro de una cifra: la «D» o la «O»
 * por un cero («88D.502», «1.0D7.514»). Solo en tokens con forma de importe
 * —grupos de tres tras un punto de millar— y con al menos cuatro dígitos de
 * verdad, para no tocar nunca una palabra.
 *
 * Importa porque, si no se arregla aquí, el modelo lo «arregla» él: en la
 * primera prueba leyó «88D.502» como 880,5 millones. Acertó, pero adivinando.
 */
export function repararCifras(texto: string): string {
  return texto.replace(/(?<![\p{L}\d])[\dDO]{1,3}(?:\.[\dDO]{3})+(?![\p{L}\d])/gu, (token) =>
    (token.match(/\d/g) ?? []).length >= 4 ? token.replace(/[DO]/g, "0") : token,
  );
}

/**
 * Líneas a párrafos: une las líneas cortadas, deshace los guiones de final de
 * línea y corta donde el documento cortaba (fin de bloque).
 */
export function parrafos(lineas: readonly LineaSeccion[]): Parrafo[] {
  const salida: Parrafo[] = [];
  let actual: Parrafo | undefined;

  for (const linea of lineas) {
    const texto = repararCifras(linea.texto.trim());
    if (!texto) continue;
    if (!actual) {
      actual = { texto, desde: linea.pagina, hasta: linea.pagina };
    } else if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]-$/.test(actual.texto) && /^[a-záéíóúñ]/.test(texto)) {
      actual.texto = actual.texto.slice(0, -1) + texto;
      actual.hasta = linea.pagina;
    } else {
      actual.texto += ` ${texto}`;
      actual.hasta = linea.pagina;
    }
    if (linea.finBloque) {
      salida.push(actual);
      actual = undefined;
    }
  }
  if (actual) salida.push(actual);
  return salida;
}

/** Un párrafo demasiado largo se parte por frases. */
function partirLargo(p: Parrafo): Parrafo[] {
  if (p.texto.length <= MAXIMO) return [p];
  const frases = p.texto.split(/(?<=[.;:])\s+(?=[A-ZÁÉÍÓÚÑ(«"])/);
  const trozos: Parrafo[] = [];
  let buffer = "";
  for (const frase of frases) {
    if (buffer && buffer.length + frase.length + 1 > OBJETIVO) {
      trozos.push({ texto: buffer, desde: p.desde, hasta: p.hasta });
      buffer = frase;
    } else {
      buffer = buffer ? `${buffer} ${frase}` : frase;
    }
  }
  if (buffer) trozos.push({ texto: buffer, desde: p.desde, hasta: p.hasta });
  // Una «frase» de 5.000 caracteres es una tabla aplanada: se corta a lo bruto.
  return trozos.flatMap((t) =>
    t.texto.length <= MAXIMO
      ? [t]
      : Array.from({ length: Math.ceil(t.texto.length / OBJETIVO) }, (_, i) => ({
          ...t,
          texto: t.texto.slice(i * OBJETIVO, (i + 1) * OBJETIVO),
        })),
  );
}

export function trocear(seccion: Seccion): Pasaje[] {
  const pasajes: Pasaje[] = [];
  let buffer: Parrafo | undefined;

  const emitir = () => {
    if (buffer && buffer.texto.length >= MINIMO) {
      pasajes.push({
        seccion: seccion.tipo,
        ...(seccion.numero !== undefined ? { numero: seccion.numero } : {}),
        titulo: seccion.titulo,
        paginaDesde: buffer.desde,
        paginaHasta: buffer.hasta,
        texto: buffer.texto,
      });
    }
    buffer = undefined;
  };

  for (const p of parrafos(seccion.lineas).flatMap(partirLargo)) {
    if (buffer && buffer.texto.length + p.texto.length + 1 > MAXIMO) emitir();
    buffer = buffer
      ? { texto: `${buffer.texto}\n${p.texto}`, desde: buffer.desde, hasta: p.hasta }
      : { ...p };
    if (buffer.texto.length >= OBJETIVO) emitir();
  }
  emitir();

  return pasajes;
}
