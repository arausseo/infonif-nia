import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { config as cargarDotenv } from "dotenv";

/**
 * Sube paquetes a la base de conocimiento de un API.
 *
 *   pnpm --filter @nia/documentos subir -- salida/MRM011022099.json
 *   pnpm --filter @nia/documentos subir -- --listar
 *   pnpm --filter @nia/documentos subir -- --borrar A46103834/MRM011022099
 *
 * Destino y secreto, por entorno: `NIA_API_URL` (por defecto el API local) y
 * `NIA_SECRETO` (por defecto el `AGENT_SHARED_SECRET` del .env). Para subir a
 * otra máquina se pasan en la línea de órdenes y no se escriben en ningún
 * fichero: el secreto de un servidor no tiene por qué vivir en el .env de otro.
 */

cargarDotenv({ path: ["../../.env", ".env"], quiet: true });

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    listar: { type: "boolean", default: false },
    borrar: { type: "string" },
  },
});

const base = (process.env.NIA_API_URL ?? "http://localhost:3000").replace(/\/$/, "");
const secreto = process.env.NIA_SECRETO ?? process.env.AGENT_SHARED_SECRET;
if (!secreto) {
  console.error("Falta el secreto: NIA_SECRETO o AGENT_SHARED_SECRET.");
  process.exit(1);
}
const cabeceras = { "x-shared-secret": secreto, "content-type": "application/json" };

async function comprobar(respuesta: Response, que: string): Promise<unknown> {
  const cuerpo = await respuesta.text();
  if (!respuesta.ok) {
    throw new Error(`${que}: ${respuesta.status} ${cuerpo.slice(0, 500)}`);
  }
  return cuerpo ? JSON.parse(cuerpo) : undefined;
}

if (values.listar) {
  const { documentos } = (await comprobar(
    await fetch(`${base}/internal/documentos`, { headers: cabeceras }),
    "listar",
  )) as { documentos: Array<Record<string, unknown>> };
  console.log(`${documentos.length} documentos en ${base}`);
  for (const d of documentos) {
    console.log(`  ${d.nif}  ${d.ejercicio}  ${String(d.id).padEnd(14)} ${String(d.pasajes).padStart(4)} pasajes  ${d.razonSocial ?? ""}`);
  }
} else if (values.borrar) {
  const [nif, id] = values.borrar.split("/");
  if (!nif || !id) throw new Error("--borrar NIF/ID, por ejemplo A46103834/MRM011022099");
  await comprobar(await fetch(`${base}/internal/documentos/${nif}/${id}`, { method: "DELETE", headers: cabeceras }), "borrar");
  console.log(`borrado ${nif}/${id}`);
} else {
  if (positionals.length === 0) {
    console.error("Uso: subir <paquete.json…> | --listar | --borrar NIF/ID");
    process.exit(1);
  }
  for (const ruta of positionals) {
    const cargado = (await comprobar(
      await fetch(`${base}/internal/documentos`, { method: "POST", headers: cabeceras, body: readFileSync(ruta) }),
      ruta,
    )) as Record<string, unknown>;
    console.log(`${ruta} → ${base}: ${cargado.nif} ${cargado.ejercicio} ${cargado.pasajes} pasajes`);
  }
}
