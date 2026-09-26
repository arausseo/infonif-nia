import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

/**
 * OCR con Tesseract, llamado como programa.
 *
 * Se usa el ejecutable y no un binding porque es lo que ya está medido (99 % de
 * palabras reconocidas en Mercadona y Endesa, ~2,4 s por página) y porque en el
 * servidor es un `dnf install`. La imagen entra por la entrada estándar: no se
 * escribe ningún fichero temporal con el contenido de las cuentas.
 */

const ejecutar = promisify(execFile);

/**
 * El idioma a usar. `OCR_IDIOMA` manda; si no está, se prefiere el modelo
 * rápido de español (`fast/spa`) cuando está instalado, que es con el que se
 * midió, y si no, el `spa` estándar.
 */
export async function idiomaOcr(): Promise<string> {
  if (process.env.OCR_IDIOMA) return process.env.OCR_IDIOMA;
  const { stdout, stderr } = await ejecutar("tesseract", ["--list-langs"]);
  const idiomas = `${stdout}\n${stderr}`.split(/\r?\n/).map((l) => l.trim().replace(/\\/g, "/"));
  if (idiomas.includes("fast/spa")) return "fast/spa";
  if (idiomas.includes("spa")) return "spa";
  throw new Error(
    "Tesseract no tiene el español instalado. En Fedora: dnf install tesseract-langpack-spa",
  );
}

/**
 * Reintenta dos veces. En Windows, lanzar muchos procesos seguidos falla a veces
 * al arrancar (0xC0000142) sin que el OCR tenga nada que ver; a la segunda va.
 */
export async function reconocer(png: Uint8Array, idioma: string): Promise<string> {
  for (let intento = 1; ; intento++) {
    try {
      return await reconocerUnaVez(png, idioma);
    } catch (error) {
      if (intento >= 3) throw error;
      await new Promise((r) => setTimeout(r, 500 * intento));
    }
  }
}

async function reconocerUnaVez(png: Uint8Array, idioma: string): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const proceso = spawn("tesseract", ["stdin", "stdout", "-l", idioma, "--psm", "3", "--dpi", "300"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const salida: Buffer[] = [];
    const errores: Buffer[] = [];
    proceso.stdout.on("data", (d: Buffer) => salida.push(d));
    proceso.stderr.on("data", (d: Buffer) => errores.push(d));
    proceso.on("error", rechazar);
    proceso.on("close", (codigo) => {
      if (codigo === 0) resolver(Buffer.concat(salida).toString("utf8"));
      else rechazar(new Error(`tesseract terminó con ${codigo}: ${Buffer.concat(errores).toString("utf8").slice(0, 300)}`));
    });
    proceso.stdin.end(png);
  });
}

/**
 * Corre tareas con un máximo de N a la vez, conservando el orden del resultado.
 *
 * Para el OCR: cada página es un proceso de Tesseract de un núcleo, así que en
 * una máquina de ocho núcleos se procesan varias a la vez. En el servidor, uno.
 */
export async function conLimite<T, R>(
  elementos: readonly T[],
  limite: number,
  tarea: (elemento: T, indice: number) => Promise<R>,
): Promise<R[]> {
  const resultados = new Array<R>(elementos.length);
  let siguiente = 0;
  const trabajadores = Array.from({ length: Math.max(1, Math.min(limite, elementos.length)) }, async () => {
    while (siguiente < elementos.length) {
      const i = siguiente++;
      resultados[i] = await tarea(elementos[i]!, i);
    }
  });
  await Promise.all(trabajadores);
  return resultados;
}
