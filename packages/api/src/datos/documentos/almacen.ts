import { registro } from "../../comun/registro.js";
import { obtenerRedis } from "../redis/cliente.js";
import { indexarTerminos, type PasajeIndexado } from "./busqueda.js";
import { desdeBase64, type Paquete } from "./paquete.js";

/**
 * Dónde viven los pasajes: en Redis (Valkey en la .33), un hash por empresa.
 *
 * No es PostgreSQL con pgvector, que es lo que propone BASE-CONOCIMIENTO §3. La
 * .33 no tiene memoria para otro servicio (§8 y la conversación de la PoC), y
 * para unos pocos documentos no hace falta: una empresa son unos cientos de
 * pasajes, que caben de sobra en memoria y se recorren en un milisegundo.
 *
 * La forma de las funciones es la de un almacén cualquiera. Pasar a Postgres es
 * reescribir este fichero y nada más.
 *
 *   nia:docs:v1:nif:{NIF}       hash  idDocumento → paquete (JSON)
 *   nia:docs:v1:version:{NIF}   entero, sube con cada cambio: invalida la caché
 *   nia:docs:v1:nifs            conjunto de NIF con documentos
 */

const PREFIJO = "nia:docs:v1";
const claveNif = (nif: string) => `${PREFIJO}:nif:${nif}`;
const claveVersion = (nif: string) => `${PREFIJO}:version:${nif}`;
const CLAVE_NIFS = `${PREFIJO}:nifs`;

export interface DocumentoCargado {
  id: string;
  nif: string;
  razonSocial?: string;
  ejercicio: number;
  origen: string;
  paginas: number;
  pasajes: number;
  calidadMedia: number;
  paginasOcr: number;
  cargadoEn: string;
}

interface Guardado {
  cargadoEn: string;
  paquete: Paquete;
}

export async function guardarDocumento(paquete: Paquete): Promise<DocumentoCargado> {
  const redis = obtenerRedis();
  const { nif, id } = paquete.documento;
  const guardado: Guardado = { cargadoEn: new Date().toISOString(), paquete };
  await redis
    .multi()
    .hset(claveNif(nif), id, JSON.stringify(guardado))
    .sadd(CLAVE_NIFS, nif)
    .incr(claveVersion(nif))
    .exec();
  return resumen(guardado);
}

export async function borrarDocumento(nif: string, id: string): Promise<boolean> {
  const redis = obtenerRedis();
  const borrados = await redis.hdel(claveNif(nif), id);
  if (borrados > 0) {
    await redis.incr(claveVersion(nif));
    if ((await redis.hlen(claveNif(nif))) === 0) await redis.srem(CLAVE_NIFS, nif);
  }
  return borrados > 0;
}

function resumen({ cargadoEn, paquete }: Guardado): DocumentoCargado {
  const d = paquete.documento;
  return {
    id: d.id,
    nif: d.nif,
    ...(d.razonSocial ? { razonSocial: d.razonSocial } : {}),
    ejercicio: d.ejercicio,
    origen: d.origen,
    paginas: d.paginas,
    pasajes: paquete.pasajes.length,
    calidadMedia: d.calidad.calidadMedia,
    paginasOcr: d.calidad.paginasOcr,
    cargadoEn,
  };
}

export async function listarDocumentos(): Promise<DocumentoCargado[]> {
  const redis = obtenerRedis();
  const nifs = await redis.smembers(CLAVE_NIFS);
  const listas = await Promise.all(
    nifs.map(async (nif) =>
      Object.values(await redis.hgetall(claveNif(nif))).map((j) => resumen(JSON.parse(j) as Guardado)),
    ),
  );
  return listas.flat().sort((a, b) => a.nif.localeCompare(b.nif) || b.ejercicio - a.ejercicio);
}

// ─── Lectura para la búsqueda, con caché ──────────────────────────────────────

export interface CorpusEmpresa {
  documentos: DocumentoCargado[];
  pasajes: PasajeIndexado[];
}

/**
 * Deserializar los vectores y contar términos cuesta más que buscar, así que se
 * hace una vez por versión. La versión la sube cada carga o borrado: basta una
 * lectura de un entero para saber si lo que hay en memoria sigue valiendo.
 */
const cache = new Map<string, { version: string; corpus: CorpusEmpresa }>();
const MAXIMO_EN_CACHE = 20;

export async function corpusDeEmpresa(nif: string): Promise<CorpusEmpresa> {
  const redis = obtenerRedis();
  const version = (await redis.get(claveVersion(nif))) ?? "0";
  const enCache = cache.get(nif);
  if (enCache?.version === version) return enCache.corpus;

  const guardados = Object.values(await redis.hgetall(claveNif(nif))).map((j) => JSON.parse(j) as Guardado);
  const pasajes: PasajeIndexado[] = [];
  for (const { paquete } of guardados) {
    for (const p of paquete.pasajes) {
      pasajes.push({
        documentoId: paquete.documento.id,
        ejercicio: paquete.documento.ejercicio,
        seccion: p.seccion,
        ...(p.numero !== undefined ? { numero: p.numero } : {}),
        titulo: p.titulo,
        paginaDesde: p.paginaDesde,
        paginaHasta: p.paginaHasta,
        texto: p.texto,
        vector: desdeBase64(p.vector),
        // El título cuenta para el léxico: «¿qué dice de las existencias?» tiene
        // que encontrar la nota de existencias aunque el párrafo no repita la palabra.
        ...indexarTerminos(`${p.titulo}\n${p.texto}`),
      });
    }
  }
  const corpus = { documentos: guardados.map(resumen), pasajes };

  if (cache.size >= MAXIMO_EN_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(nif, { version, corpus });
  registro.debug({ nif, documentos: corpus.documentos.length, pasajes: pasajes.length }, "corpus de empresa cargado");
  return corpus;
}
