import { DIMENSIONES, MODELO, prefijoPasaje } from "@nia/semantica";
import type { Pasaje } from "./pasajes.js";

/**
 * Embeddings de los pasajes, con el MISMO modelo con que el API vectoriza las
 * preguntas.
 *
 * No es un detalle: los e5 son asimétricos (`passage:` aquí, `query:` allí) y
 * un vector de otro modelo no es comparable con nada. El paquete lleva el nombre
 * del modelo y el API rechaza lo que no case.
 */

type Extractor = (
  textos: string[],
  opciones: { pooling: "mean"; normalize: boolean },
) => Promise<{ data: Iterable<number> }>;

let extractor: Promise<Extractor> | undefined;

async function cargar(): Promise<Extractor> {
  extractor ??= (async () => {
    const { pipeline } = await import("@huggingface/transformers");
    return (await pipeline("feature-extraction", MODELO)) as unknown as Extractor;
  })();
  return extractor;
}

const ETIQUETAS = { auditoria: "Informe de auditoría", memoria: "Memoria", gestion: "Informe de gestión" };

/**
 * Lo que se vectoriza no es solo el texto: va precedido de dónde sale. Un
 * párrafo de la nota de provisiones que no dice «provisión» en ninguna parte
 * sigue siendo de provisiones, y así el vector lo sabe.
 */
export function textoParaVectorizar(pasaje: Pasaje, ejercicio: number | undefined): string {
  const donde = pasaje.numero !== undefined ? `${pasaje.numero}. ${pasaje.titulo}` : pasaje.titulo;
  return `${ETIQUETAS[pasaje.seccion]}${ejercicio ? ` ${ejercicio}` : ""} — ${donde}\n${pasaje.texto}`;
}

export function aBase64(vector: Float32Array): string {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString("base64");
}

export async function vectorizar(
  textos: readonly string[],
  alAvanzar?: (hechos: number, total: number) => void,
): Promise<Float32Array[]> {
  const extraer = await cargar();
  const salida: Float32Array[] = [];
  const LOTE = 8;
  for (let i = 0; i < textos.length; i += LOTE) {
    const lote = textos.slice(i, i + LOTE).map(prefijoPasaje);
    const resultado = await extraer(lote, { pooling: "mean", normalize: true });
    const plano = Float32Array.from(resultado.data);
    for (let j = 0; j < lote.length; j++) {
      salida.push(plano.slice(j * DIMENSIONES, (j + 1) * DIMENSIONES));
    }
    alAvanzar?.(Math.min(i + LOTE, textos.length), textos.length);
  }
  return salida;
}

export { DIMENSIONES, MODELO };
