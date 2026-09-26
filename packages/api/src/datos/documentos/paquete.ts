import { DIMENSIONES, MODELO } from "@nia/semantica";
import { z } from "zod";

/**
 * El paquete que produce `@nia/documentos` y que se sube a `/internal/documentos`.
 *
 * Es un borde externo: viene de otra máquina, así que se valida entero aunque lo
 * haya generado código nuestro. Lo que más importa comprobar es el modelo: un
 * vector de otro modelo, o de otra dimensión, no falla al buscar — devuelve
 * pasajes que no tienen nada que ver, que es peor.
 */

const Seccion = z.enum(["auditoria", "memoria", "gestion"]);

const Pasaje = z
  .object({
    seccion: Seccion,
    numero: z.number().int().min(0).max(99).optional(),
    titulo: z.string().min(1).max(200),
    paginaDesde: z.number().int().positive(),
    paginaHasta: z.number().int().positive(),
    texto: z.string().min(1).max(4_000),
    /** Float32 de DIMENSIONES, en base64. */
    vector: z.string().min(1),
  })
  .strict();

export const Paquete = z
  .object({
    formato: z.literal(1),
    modelo: z.literal(MODELO, {
      errorMap: () => ({ message: `Los vectores tienen que ser de ${MODELO}, el modelo con que se vectorizan las preguntas` }),
    }),
    dimensiones: z.literal(DIMENSIONES),
    documento: z
      .object({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
        nif: z.string().regex(/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/, "NIF de sociedad no válido"),
        razonSocial: z.string().max(200).optional(),
        ejercicio: z.number().int().min(1990).max(2100),
        origen: z.string().max(200),
        paginas: z.number().int().positive(),
        procesadoEn: z.string(),
        calidad: z
          .object({
            paginasConCapa: z.number().int().min(0),
            paginasOcr: z.number().int().min(0),
            paginasGiradas: z.number().int().min(0),
            paginasSaltadas: z.number().int().min(0),
            calidadMedia: z.number().min(0).max(1),
            paginasDudosas: z.array(z.number().int().positive()),
          })
          .strict(),
        indice: z.array(
          z
            .object({
              seccion: Seccion,
              numero: z.number().int().min(0).max(99).optional(),
              titulo: z.string().max(200),
              paginaDesde: z.number().int().positive(),
              paginaHasta: z.number().int().positive(),
            })
            .strict(),
        ),
      })
      .strict(),
    pasajes: z.array(Pasaje).min(1).max(5_000),
  })
  .strict()
  .superRefine((paquete, ctx) => {
    const bytes = DIMENSIONES * 4;
    paquete.pasajes.forEach((p, i) => {
      if (Buffer.from(p.vector, "base64").length !== bytes) {
        ctx.addIssue({ code: "custom", path: ["pasajes", i, "vector"], message: `El vector no mide ${DIMENSIONES}` });
      }
    });
  });

export type Paquete = z.infer<typeof Paquete>;

export function desdeBase64(vector: string): Float32Array {
  const bytes = Buffer.from(vector, "base64");
  // Copia a un buffer propio y alineado: el de Buffer puede venir de un pool
  // compartido con un desplazamiento que no sea múltiplo de 4.
  const alineado = new Uint8Array(bytes.length);
  alineado.set(bytes);
  return new Float32Array(alineado.buffer);
}
