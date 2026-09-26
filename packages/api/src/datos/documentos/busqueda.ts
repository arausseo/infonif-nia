/**
 * Búsqueda híbrida sobre los pasajes de UNA empresa: léxica y semántica,
 * fusionadas.
 *
 * Las dos, porque cada una falla donde acierta la otra. «Deterioro», «aval» o
 * «vinculada» son términos exactos que el léxico clava y un vector aproxima; «¿por
 * qué ganó menos?» no comparte una sola palabra con «el resultado se vio
 * afectado por…», y ahí es el vector el que acierta.
 *
 * Todo en memoria y por fuerza bruta. Los pasajes de una empresa son unos
 * cientos: recorrerlos cuesta menos que cualquier índice. El filtro por NIF no es
 * un parámetro de esta función —es que no recibe otros pasajes—, y eso es a
 * propósito (BASE-CONOCIMIENTO §2): no hay forma de que se cuele otra empresa.
 */

export interface PasajeIndexado {
  documentoId: string;
  ejercicio: number;
  seccion: "auditoria" | "memoria" | "gestion";
  numero?: number;
  titulo: string;
  paginaDesde: number;
  paginaHasta: number;
  texto: string;
  vector: Float32Array;
  /** Frecuencia de cada término, para el léxico. Se calcula al cargar. */
  terminos: Map<string, number>;
  longitud: number;
}

export interface Encontrado {
  pasaje: PasajeIndexado;
  puntuacion: number;
  via: "ambas" | "lexica" | "semantica";
}

const VACIAS = new Set(
  (
    "de la el los las del al en y o u a e con por para que se su sus lo un una unos unas es son fue " +
    "ha han como mas pero sin sobre entre desde hasta este esta estos estas ese esa dicho dicha " +
    "cual cuales ser sido esta estan hay muy tambien no si ya le les nos sociedad ejercicio euros miles"
  ).split(" "),
);

/** Minúsculas, sin acentos, sin plurales simples. Suficiente para español técnico. */
export function terminosDe(texto: string): string[] {
  return (
    texto
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[a-z0-9ñ]+/g) ?? []
  )
    .filter((t) => t.length >= 3 && !VACIAS.has(t) && !/^\d+$/.test(t))
    .map((t) => (t.length > 5 && t.endsWith("es") ? t.slice(0, -2) : t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t));
}

export function indexarTerminos(texto: string): { terminos: Map<string, number>; longitud: number } {
  const terminos = new Map<string, number>();
  const lista = terminosDe(texto);
  for (const t of lista) terminos.set(t, (terminos.get(t) ?? 0) + 1);
  return { terminos, longitud: lista.length };
}

/** BM25 clásico (k1 = 1,2; b = 0,75). */
function lexica(pasajes: readonly PasajeIndexado[], pregunta: string): Array<{ i: number; p: number }> {
  const consulta = [...new Set(terminosDe(pregunta))];
  if (consulta.length === 0 || pasajes.length === 0) return [];
  const media = pasajes.reduce((s, p) => s + p.longitud, 0) / pasajes.length || 1;
  const idf = new Map(
    consulta.map((t) => {
      const df = pasajes.filter((p) => p.terminos.has(t)).length;
      return [t, Math.log(1 + (pasajes.length - df + 0.5) / (df + 0.5))];
    }),
  );
  return pasajes
    .map((p, i) => {
      let puntuacion = 0;
      for (const t of consulta) {
        const tf = p.terminos.get(t);
        if (!tf) continue;
        puntuacion += (idf.get(t) ?? 0) * ((tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * p.longitud) / media)));
      }
      return { i, p: puntuacion };
    })
    .filter((r) => r.p > 0)
    .sort((a, b) => b.p - a.p);
}

function semantica(pasajes: readonly PasajeIndexado[], vector: Float32Array): Array<{ i: number; p: number }> {
  return pasajes
    .map((pasaje, i) => {
      let producto = 0;
      // Vectores normalizados en origen: el coseno es el producto escalar.
      for (let d = 0; d < vector.length; d++) producto += (vector[d] ?? 0) * (pasaje.vector[d] ?? 0);
      return { i, p: producto };
    })
    .sort((a, b) => b.p - a.p);
}

/**
 * Fusión por rango recíproco (k = 60). No mezcla puntuaciones —las de BM25 y las
 * del coseno no son comparables—, solo posiciones: lo que sale arriba en las dos
 * listas gana.
 */
export function buscarPasajes(
  pasajes: readonly PasajeIndexado[],
  consulta: { pregunta: string; vector?: Float32Array; limite?: number },
): Encontrado[] {
  const limite = consulta.limite ?? 5;
  const PROFUNDIDAD = 40;
  const K = 60;

  const deLexica = lexica(pasajes, consulta.pregunta).slice(0, PROFUNDIDAD);
  const deSemantica = consulta.vector ? semantica(pasajes, consulta.vector).slice(0, PROFUNDIDAD) : [];

  const acumulado = new Map<number, { puntuacion: number; lexica: boolean; semantica: boolean }>();
  deLexica.forEach(({ i }, rango) => {
    const a = acumulado.get(i) ?? { puntuacion: 0, lexica: false, semantica: false };
    a.puntuacion += 1 / (K + rango + 1);
    a.lexica = true;
    acumulado.set(i, a);
  });
  deSemantica.forEach(({ i }, rango) => {
    const a = acumulado.get(i) ?? { puntuacion: 0, lexica: false, semantica: false };
    a.puntuacion += 1 / (K + rango + 1);
    a.semantica = true;
    acumulado.set(i, a);
  });

  return [...acumulado]
    .sort((a, b) => b[1].puntuacion - a[1].puntuacion)
    .slice(0, limite)
    .map(([i, a]) => ({
      pasaje: pasajes[i]!,
      puntuacion: Math.round(a.puntuacion * 10_000) / 10_000,
      via: a.lexica && a.semantica ? "ambas" : a.lexica ? "lexica" : "semantica",
    }));
}
