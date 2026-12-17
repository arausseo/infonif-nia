import { config as cargarDotenv } from "dotenv";
import { z } from "zod";
import { ErrorConfiguracion } from "./errores.js";

// El .env vive en la raíz del monorepo; los scripts se ejecutan desde packages/api.
cargarDotenv({ path: [".env", "../../.env"] });

const booleano = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const EsquemaEntorno = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PUERTO: z.coerce.number().int().positive().default(3000),
  LOG_NIVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  ORIGENES_PERMITIDOS: z.string().default("http://localhost:5174"),

  // API de Infonif: el origen real de los datos (docs/API-INFONIF.md).
  // La apikey no es un secreto —viaja en el bundle público del buscador actual—,
  // pero se configura para poder rotarla sin tocar código.
  INFONIF_API_URL: z.string().url().default("https://bbdd-api.infonif.es/api"),
  INFONIF_API_KEY: z.string().optional(),
  INFONIF_TIEMPO_LIMITE_MS: z.coerce.number().int().positive().default(45_000),

  /**
   * API de productos y datos de Infonif (`icif-apigw`). Es OTRO servicio, con
   * otra autenticación: cabecera `ICIF-APIKEY` en vez de `apikey`.
   *
   * Y con una diferencia que importa más: **cada llamada consume un crédito**
   * del titular de la clave. No es una lectura gratuita.
   */
  ICIF_API_URL: z.string().url().default("https://api.infonif.es/v1"),
  /**
   * Clave de respaldo, para cuando el usuario conectado no tiene la suya.
   *
   * Ojo con lo que significa: los créditos que se gastan con ella **los paga
   * Gedesco**, no el usuario. Por eso se puede apagar (`ICIF_PERMITIR_GENERICA`)
   * y por eso el uso queda registrado.
   */
  ICIF_APIKEY_GENERICA: z.string().optional(),
  /**
   * Si un usuario SIN clave propia puede gastar de la genérica. En false, sin
   * clave propia no hay dato: la herramienta lo dice y no llama a nadie.
   */
  ICIF_PERMITIR_GENERICA: booleano.default("true"),
  ICIF_TIEMPO_LIMITE_MS: z.coerce.number().int().positive().default(20_000),
  /**
   * Cuánto vive en Redis la clave de un usuario. Se renueva en cada `mint`, así
   * que en la práctica dura lo que dure su sesión en el portal.
   */
  ICIF_CLAVE_TTL_SEGUNDOS: z.coerce.number().int().positive().default(43_200),
  /**
   * Cuánto se considera fresco el resumen de facetas. Sus datos cambian una vez
   * al día, así que 24 h. Pasado ese tiempo NO se descarta: se sigue sirviendo
   * mientras se refresca por detrás.
   */
  INFONIF_RESUMEN_TTL_SEGUNDOS: z.coerce.number().int().positive().default(86_400),
  /**
   * Cuánto sobrevive en Redis. Es una red de seguridad muy por encima del TTL:
   * si Infonif estuviera caído dos días, preferimos servir un vocabulario viejo
   * a no poder ni traducir una provincia.
   */
  /** Cuánto se considera fresco el catálogo de campos comprables. */
  INFONIF_CATALOGO_TTL_SEGUNDOS: z.coerce.number().int().positive().default(86_400),
  INFONIF_CATALOGO_CADUCIDAD_SEGUNDOS: z.coerce.number().int().positive().default(604_800),

  INFONIF_RESUMEN_CADUCIDAD_SEGUNDOS: z.coerce.number().int().positive().default(604_800),

  // SQL Server. Solo lectura, siempre.
  // Fuera del camino crítico del MVP: los derechos se resuelven por su API
  // (GET /buscador/planBBDD). Se deja configurado para cuando haga falta.
  MSSQL_HOST: z.string().default("localhost"),
  MSSQL_PUERTO: z.coerce.number().int().positive().default(1433),
  MSSQL_USER: z.string().default("sa"),
  MSSQL_PASSWORD: z.string().default(""),
  MSSQL_DATABASE: z.string().default("infonif"),
  MSSQL_ENCRYPT: booleano.default("false"),
  MSSQL_TRUST_CERT: booleano.default("true"),

  REDIS_URL: z.string().default("redis://localhost:6379"),

  // Opcionales en Fase 0: se exigen en la fase que los estrena.
  ANTHROPIC_API_KEY: z.string().optional(),
  /**
   * Modelo que usa el bucle del agente.
   *
   * Configurable porque Anthropic retira modelos con fecha: cuando eso pasa, la
   * API responde 404 a todos los turnos. Con la variable, el cambio es tocar el
   * `.env` y reiniciar, sin desplegar código. Ver la tabla de retiradas en
   * https://platform.claude.com/docs/en/about-claude/model-deprecations
   */
  ANTHROPIC_MODELO: z.string().min(1).default("claude-sonnet-5-5"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  LANGFUSE_BASE_URL: z.string().optional(),
  LANGFUSE_PUBLIC_KEY: z.string().optional(),
  LANGFUSE_SECRET_KEY: z.string().optional(),

  AGENT_SHARED_SECRET: z.string().optional(),
  /**
   * Deja leer la base de conocimiento sin sesión. SOLO PARA PRUEBAS.
   *
   * Existe porque en producción el IIS no puede acuñar tokens: sale a la IP
   * pública de bbdd-api2 y no vuelve (hairpin NAT), y ahí no se puede tocar el
   * fichero hosts. Sin token, todo usuario es anónimo y consultar_documentos
   * no le deja leer.
   *
   * Encendido, cualquiera que llame a /v1/conversar —que es público— lee lo
   * cargado, no solo los usuarios de UsuariosIA. Se apaga al terminar.
   */
  DOCUMENTOS_SIN_SESION: booleano.default("false"),
  TOKEN_TTL_SEGUNDOS: z.coerce.number().int().positive().default(900),
});

export type Entorno = z.infer<typeof EsquemaEntorno>;

function leerEntorno(): Entorno {
  const resultado = EsquemaEntorno.safeParse(process.env);
  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new ErrorConfiguracion(`Variables de entorno inválidas:\n${detalle}`);
  }
  return resultado.data;
}

export const config = leerEntorno();

export const esProduccion = config.NODE_ENV === "production";

/**
 * Páginas donde se embebe el widget. Van fijos para no depender de que el
 * `.env` de cada máquina recuerde todos los vhosts del portal.
 *
 * CORS compara el `Origin` del navegador por igualdad exacta: `https://`,
 * sin barra final, sin ruta. Extraer de `ORIGENES_PERMITIDOS` no sustituye
 * esta lista: la une.
 */
const ORIGENES_PORTAL = [
  "https://infonif.economia3.com",
  "https://infoniftest.economia3.com",
  "https://devel.infonif.es",
  "https://www.infonif.es",
  "https://infonif.es",
];

export const origenesPermitidos = [
  ...new Set([
    ...ORIGENES_PORTAL,
    ...config.ORIGENES_PERMITIDOS.split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  ]),
];

/**
 * Para claves que solo hacen falta en algunas fases. Falla en el arranque de la
 * función que las necesita, no en el arranque del proceso.
 */
export function exigir<C extends keyof Entorno>(clave: C): NonNullable<Entorno[C]> {
  const valor = config[clave];
  if (valor === undefined || valor === "") {
    throw new ErrorConfiguracion(`Falta la variable de entorno ${String(clave)}`);
  }
  return valor as NonNullable<Entorno[C]>;
}
