import { llave, parecido } from "./texto.js";

/**
 * Los títulos que se esperan en cada parte de unas cuentas depositadas.
 *
 * Son el **ancla** del troceado. Sin ellos, cualquier lista numerada parece una
 * memoria: las políticas contables de la nota 5 vienen numeradas, las tablas
 * también, y el índice más todavía.
 */

/**
 * Notas de la memoria según el PGC (RD 1514/2007, modelo normal), más las que
 * se vieron en empresas reales con título propio pero estable.
 *
 * Las empresas renumeran y fusionan notas —Mercadona no tiene «Moneda
 * extranjera», Endesa añade «Regulación sectorial»—, pero los títulos no
 * cambian. Por eso se compara el título y no el número.
 */
export const NOTAS_MEMORIA = [
  "Actividad de la empresa",
  "Bases de presentación de las cuentas anuales",
  "Aplicación de resultados",
  "Normas de registro y valoración",
  "Inmovilizado material",
  "Inversiones inmobiliarias",
  "Inmovilizado intangible",
  "Arrendamientos y otras operaciones de naturaleza similar",
  "Instrumentos financieros",
  "Activos financieros",
  "Pasivos financieros",
  "Existencias",
  "Moneda extranjera",
  "Situación fiscal",
  "Ingresos y gastos",
  "Provisiones y contingencias",
  "Información sobre medio ambiente",
  "Retribuciones a largo plazo al personal",
  "Subvenciones, donaciones y legados",
  "Combinaciones de negocios",
  "Negocios conjuntos",
  "Activos no corrientes mantenidos para la venta",
  "Hechos posteriores al cierre",
  "Operaciones con partes vinculadas",
  "Otra información",
  "Información segmentada",
  "Patrimonio neto",
  "Fondos propios",
  "Deudores comerciales y otras cuentas a cobrar",
  "Empresas del grupo",
  "Deudas a largo plazo",
  "Administraciones públicas y situación fiscal",
  "Regulación sectorial",
  "Política general de control y gestión de riesgos",
  "Instrumentos financieros derivados",
  // Para «6. Inmovilizado», a secas, que algunas memorias usan para el
  // material y el intangible juntos.
  "Inmovilizado",
] as const;

/**
 * Apartados del informe de auditoría (NIA-ES 700 y siguientes).
 *
 * Aquí el orden no está numerado, así que se corta por título. Son los que
 * importan para el análisis: la opinión y lo que la matiza.
 */
export const APARTADOS_AUDITORIA = [
  "Opinión",
  "Opinión con salvedades",
  "Opinión desfavorable",
  "Denegación de opinión",
  "Fundamento de la opinión",
  "Fundamento de la opinión con salvedades",
  "Fundamento de la opinión desfavorable",
  "Fundamento de la denegación de opinión",
  "Párrafo de énfasis",
  "Incertidumbre material relacionada con la empresa en funcionamiento",
  "Cuestiones clave de la auditoría",
  "Aspectos más relevantes de la auditoría",
  "Otras cuestiones",
  "Otra información: Informe de gestión",
  "Responsabilidad de los administradores en relación con las cuentas anuales",
  "Responsabilidad de los administradores y de la comisión de auditoría en relación con las cuentas anuales",
  "Responsabilidades del auditor en relación con la auditoría de las cuentas anuales",
  "Informe sobre otros requerimientos legales y reglamentarios",
] as const;

/** Clave de comparación de títulos de nota. «Sociedad» y «compañía» valen por «empresa». */
export function claveNota(titulo: string): string {
  return llave(titulo).replace(/sociedad/g, "empresa").replace(/compania/g, "empresa");
}

const LLAVES_NOTAS = NOTAS_MEMORIA.map((c) => ({ llave: llave(c), canonica: c }));

export interface Coincidencia {
  canonica: string | undefined;
  /** 0–1. Por encima de 0,8 se considera el mismo título. */
  parecido: number;
}

/**
 * El título canónico más parecido que aún no ha salido.
 *
 * Contenerse uno a otro cuenta como casi exacto, pero se puntúa por cuánto
 * cubren: «Activos financieros» dentro de «Activos financieros a largo y corto
 * plazo» es 0,95 y algo; dentro de una línea de doscientas letras, bastante
 * menos. Lo que ya salió no se vuelve a ofrecer: una memoria no tiene dos
 * «Existencias».
 */
export function notaCanonica(titulo: string, vistas: ReadonlySet<string>): Coincidencia {
  const k = claveNota(titulo);
  if (k.length < 6) return { canonica: undefined, parecido: 0 };

  let mejor: Coincidencia = { canonica: undefined, parecido: 0 };
  for (const { llave: kc, canonica } of LLAVES_NOTAS) {
    if (vistas.has(canonica)) continue;
    const r =
      kc.includes(k) || k.includes(kc)
        ? 0.95 + (0.05 * Math.min(k.length, kc.length)) / Math.max(k.length, kc.length)
        : parecido(k, kc);
    if (r > mejor.parecido) mejor = { canonica, parecido: r };
  }
  return mejor.parecido >= 0.8 ? mejor : { canonica: undefined, parecido: mejor.parecido };
}

const LLAVES_AUDITORIA = APARTADOS_AUDITORIA.map((c) => ({ llave: llave(c), canonico: c }));

/**
 * Si una línea es el título de un apartado del informe de auditoría.
 *
 * Exige línea corta: «opinión» aparece cien veces dentro de párrafos, y solo es
 * título cuando va sola.
 */
export function apartadoAuditoria(linea: string): string | undefined {
  if (linea.length > 120) return undefined;
  const k = llave(linea);
  if (k.length < 7) return undefined;
  let mejor: { canonico: string; r: number } | undefined;
  for (const { llave: kc, canonico } of LLAVES_AUDITORIA) {
    // Sin tolerancia de «contiene»: «Opinión» está contenida en todas las demás.
    const r = parecido(k, kc);
    if (r >= 0.88 && (!mejor || r > mejor.r)) mejor = { canonico, r };
  }
  return mejor?.canonico;
}
