import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyInstance, RawServerDefault } from "fastify";
import type { registro } from "../comun/registro.js";
import { secretoValido } from "../agente/sesion.js";
import { borrarDocumento, guardarDocumento, listarDocumentos } from "../datos/documentos/almacen.js";
import { Paquete } from "../datos/documentos/paquete.js";

type Servidor = FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse, typeof registro>;

/**
 * Carga de la base de conocimiento: `/internal/documentos`.
 *
 * Como `/internal/mint`, **no debe ser alcanzable desde internet**: en nginx va
 * bajo el mismo `location /nia/internal/` restringido por IP, y además exige el
 * secreto compartido. Quien pueda llamar aquí puede poner en boca del agente lo
 * que quiera sobre cualquier empresa.
 *
 * No recibe PDF: recibe el paquete ya procesado por `@nia/documentos`, que corre
 * en otra máquina. El OCR no cabe en la memoria del servidor del API.
 */

/** Un depósito de 150 páginas son ~2 MB de paquete. Esto deja margen de sobra. */
const LIMITE_CUERPO = 32 * 1024 * 1024;

export function registrarDocumentos(app: Servidor): void {
  app.addHook("onRequest", async (peticion, respuesta) => {
    if (!peticion.url.startsWith("/internal/documentos")) return;
    if (!secretoValido(peticion.headers["x-shared-secret"] as string | undefined)) {
      return respuesta.status(403).send({ codigo: "PROHIBIDO" });
    }
  });

  app.post("/internal/documentos", { bodyLimit: LIMITE_CUERPO }, async (peticion, respuesta) => {
    const validado = Paquete.safeParse(peticion.body);
    if (!validado.success) {
      return respuesta.status(400).send({
        codigo: "VALIDACION",
        mensaje: validado.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      });
    }
    const cargado = await guardarDocumento(validado.data);
    peticion.log.info(
      { nif: cargado.nif, documento: cargado.id, ejercicio: cargado.ejercicio, pasajes: cargado.pasajes },
      "documento cargado en la base de conocimiento",
    );
    return respuesta.status(201).send(cargado);
  });

  app.get("/internal/documentos", async () => ({ documentos: await listarDocumentos() }));

  app.delete<{ Params: { nif: string; id: string } }>("/internal/documentos/:nif/:id", async (peticion, respuesta) => {
    const { nif, id } = peticion.params;
    const borrado = await borrarDocumento(nif.toUpperCase(), id);
    return borrado ? respuesta.status(204).send() : respuesta.status(404).send({ codigo: "NO_ENCONTRADO" });
  });
}
