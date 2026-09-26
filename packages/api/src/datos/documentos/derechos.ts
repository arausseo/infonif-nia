import { config, esProduccion } from "../../comun/config.js";
import { registro } from "../../comun/registro.js";
import type { Derechos } from "../derechos.js";

/**
 * ⚠ STUB DE LA PRUEBA DE CONCEPTO. NO VALE PARA PRODUCCIÓN.
 *
 * La regla (CLAUDE.md, regla 2; BASE-CONOCIMIENTO §2) es que un pasaje de unas
 * cuentas solo entra al contexto del modelo si el usuario **ha comprado esas
 * cuentas** —ese NIF, ese ejercicio—, y que eso se comprueba aquí, dentro de la
 * capa de datos, antes de buscar.
 *
 * Hoy no hay de dónde sacar esa información: no sabemos qué API o tabla dice
 * qué cuentas anuales ha comprado cada usuario. Mientras tanto, la PoC permite
 * leer a cualquiera con sesión, y eso es aceptable **solo** porque el widget se
 * muestra únicamente a los usuarios internos de `UsuariosIA` y los documentos
 * cargados son públicos en el Registro Mercantil.
 *
 * Para producción hay que sustituir el cuerpo de esta función por la consulta
 * real de compras, con la misma firma. Nada más cambia: la herramienta ya llama
 * aquí antes de tocar el almacén.
 */

export type AccesoDocumentos =
  | { permitido: true }
  | { permitido: false; motivo: "sinSesion" };

export function accesoADocumentos(
  derechos: Derechos,
  _nif: string,
  _ejercicio: number | undefined,
  opciones: { sinSesion: boolean } = { sinSesion: config.DOCUMENTOS_SIN_SESION },
): AccesoDocumentos {
  // DOCUMENTOS_SIN_SESION: interruptor de pruebas, ver comun/config.ts.
  if (opciones.sinSesion) return { permitido: true };
  if (derechos.usuarioId == null) return { permitido: false, motivo: "sinSesion" };
  return { permitido: true };
}

/** Al arrancar: que no se quede encendido sin que nadie se entere. */
export function avisarSiDocumentosSinSesion(): void {
  if (!config.DOCUMENTOS_SIN_SESION) return;
  registro.warn(
    `DOCUMENTOS_SIN_SESION activo${esProduccion ? " en PRODUCCIÓN" : ""}: la base de ` +
      "conocimiento se lee sin sesión, y /v1/conversar es público. Es para pruebas; apágalo al terminar.",
  );
}
