import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { procesarPdf } from "../procesar.js";

/**
 * pnpm --filter @nia/documentos procesar -- <pdf…> [--nif A46103834] [--ejercicio 2023]
 *
 * Deja un paquete JSON por PDF en `salida/` (o en --salida) y un resumen por
 * pantalla: páginas nativas y de OCR, las giradas, las dudosas y el índice de
 * secciones que ha encontrado. **Mira el índice antes de subir nada**: si faltan
 * notas o las zonas están cruzadas, se ve ahí.
 */

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    nif: { type: "string" },
    ejercicio: { type: "string" },
    "razon-social": { type: "string" },
    salida: { type: "string", default: "salida" },
    paralelo: { type: "string" },
    "sin-cache": { type: "boolean", default: false },
  },
});

if (positionals.length === 0) {
  console.error("Uso: procesar <pdf…> [--nif X] [--ejercicio AAAA] [--razon-social «…»] [--salida carpeta]");
  process.exit(1);
}
if (positionals.length > 1 && (values.nif || values.ejercicio)) {
  console.error("--nif y --ejercicio valen para un documento; con varios, deja que se infieran de la carpeta y del texto.");
  process.exit(1);
}

const salida = resolve(values.salida!);
mkdirSync(salida, { recursive: true });

let fallidos = 0;
for (const ruta of positionals) {
  // Un documento que falla no para el lote: se cuenta y se sigue.
  const informe = await procesarPdf(ruta, {
    ...(values.nif ? { nif: values.nif } : {}),
    ...(values.ejercicio ? { ejercicio: Number(values.ejercicio) } : {}),
    ...(values["razon-social"] ? { razonSocial: values["razon-social"] } : {}),
    ...(values.paralelo ? { paralelo: Number(values.paralelo) } : {}),
    ...(values["sin-cache"] ? {} : { cache: resolve(salida, ".paginas") }),
    registrar: (m) => console.error(m),
  }).catch((error: unknown) => {
    fallidos++;
    console.log(`
${ruta}: NO PROCESADO — ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (!informe) continue;
  const { documento, pasajes } = informe.paquete;
  const destino = resolve(salida, `${documento.id}.json`);
  writeFileSync(destino, JSON.stringify(informe.paquete));

  const c = documento.calidad;
  console.log(`\n${documento.id}  ${documento.razonSocial ?? "(sin razón social)"}  NIF ${documento.nif}  ejercicio ${documento.ejercicio}`);
  console.log(
    `  ${documento.paginas} págs: ${c.paginasConCapa} con capa de texto, ${c.paginasOcr} por OCR (${c.paginasGiradas} giradas), ${c.paginasSaltadas} saltadas · calidad media ${(c.calidadMedia * 100).toFixed(1)} % · ${informe.segundos} s`,
  );
  if (c.paginasDudosas.length > 0) console.log(`  dudosas: ${c.paginasDudosas.join(", ")}`);
  console.log(`  zonas: ${informe.zonas.map((z) => `${z.tipo} ${z.desde}-${z.hasta}`).join(" · ")}`);
  for (const tipo of ["auditoria", "memoria", "gestion"] as const) {
    const secciones = documento.indice.filter((s) => s.seccion === tipo);
    if (secciones.length === 0) {
      console.log(`  ${tipo}: NO ENCONTRADA`);
      continue;
    }
    console.log(`  ${tipo} (${secciones.length}):`);
    for (const s of secciones) {
      console.log(`     ${s.numero !== undefined ? `${String(s.numero).padStart(2)}.` : "   "} ${s.titulo.slice(0, 60).padEnd(60)} p${s.paginaDesde}-${s.paginaHasta}`);
    }
  }
  console.log(`  ${pasajes.length} pasajes → ${destino}`);
  for (const aviso of informe.avisos) console.log(`  AVISO: ${aviso}`);
}

if (fallidos > 0) process.exitCode = 1;
