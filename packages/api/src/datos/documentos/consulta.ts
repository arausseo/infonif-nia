import type { Derechos } from "../derechos.js";
import { vectorizarConsulta } from "../semantica.js";
import { corpusDeEmpresa, type DocumentoCargado } from "./almacen.js";
import { buscarPasajes, type Encontrado } from "./busqueda.js";
import { accesoADocumentos } from "./derechos.js";

/**
 * La consulta completa, en el orden que exige la regla 2: primero el derecho,
 * luego el filtro duro por empresa y ejercicio, y solo entonces la búsqueda.
 */

export type ResultadoDocumentos =
  | { estado: "sinSesion" }
  | { estado: "sinDocumentos" }
  | { estado: "sinEjercicio"; disponibles: number[] }
  | {
      estado: "ok";
      documentos: DocumentoCargado[];
      encontrados: Encontrado[];
      /** `false` si el modelo semántico no estaba: la búsqueda fue solo léxica. */
      conSemantica: boolean;
    };

export async function consultarDocumentos(
  derechos: Derechos,
  consulta: { nif: string; pregunta: string; ejercicio?: number; limite?: number },
): Promise<ResultadoDocumentos> {
  const nif = consulta.nif.toUpperCase().replace(/[^A-Z0-9]/g, "");

  const acceso = accesoADocumentos(derechos, nif, consulta.ejercicio);
  if (!acceso.permitido) return { estado: "sinSesion" };

  const corpus = await corpusDeEmpresa(nif);
  if (corpus.pasajes.length === 0) return { estado: "sinDocumentos" };

  const disponibles = [...new Set(corpus.documentos.map((d) => d.ejercicio))].sort((a, b) => b - a);
  const pasajes =
    consulta.ejercicio === undefined
      ? corpus.pasajes
      : corpus.pasajes.filter((p) => p.ejercicio === consulta.ejercicio);
  if (pasajes.length === 0) return { estado: "sinEjercicio", disponibles };

  const vector = await vectorizarConsulta(consulta.pregunta);
  const encontrados = buscarPasajes(pasajes, {
    pregunta: consulta.pregunta,
    ...(vector ? { vector } : {}),
    limite: consulta.limite ?? 5,
  });

  return { estado: "ok", documentos: corpus.documentos, encontrados, conSemantica: vector !== undefined };
}
