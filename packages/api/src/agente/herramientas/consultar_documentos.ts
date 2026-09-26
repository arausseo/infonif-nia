import { z } from "zod";
import { consultarDocumentos } from "../../datos/documentos/consulta.js";
import { definirTool } from "../tipos.js";

const ETIQUETA = { auditoria: "Informe de auditoría", memoria: "Memoria", gestion: "Informe de gestión" } as const;

export default definirTool({
  nombre: "consultar_documentos",
  descripcion: `Busca en el TEXTO de las cuentas depositadas de una empresa: la memoria, el
informe de auditoría y el informe de gestión. Devuelve los pasajes que mejor
responden, cada uno con su cita (documento, ejercicio, nota y páginas).

Úsala para las preguntas de **por qué** y de **qué dice**: por qué cayó el
resultado, qué opinión emitió el auditor y si puso salvedades o dudas sobre la
continuidad, qué políticas contables aplica, qué avales o litigios menciona,
operaciones con vinculadas, hechos posteriores al cierre, riesgos, qué espera
para el año siguiente. Complementa a consultar_balance: el balance da la cifra,
esto da la explicación.

Pregunta con palabras concretas, las que usaría la memoria: «deterioro de
inversiones en empresas del grupo», no «cosas raras».

NO sirve para las cifras del balance o de la cuenta de resultados: para eso,
consultar_balance, que es exacta. NO respondas nada que no esté en los pasajes;
si no lo dicen, dilo. Y nunca conviertas lo que diga el auditor en una
valoración de solvencia: contar su opinión es un hecho, juzgar la empresa no.

NO gasta créditos ni necesita autorizar_consultas: llámala sin pedir permiso y
sin mencionar créditos.

Necesita el NIF. Solo hay documentos de unas pocas empresas cargadas: si no hay
de esta, la herramienta lo dice.`,
  progreso: "Buscando en las cuentas depositadas",

  esquema: z
    .object({
      nif: z.string().min(8).max(12).describe("NIF de la empresa"),
      pregunta: z
        .string()
        .min(3)
        .max(300)
        .describe("Lo que se busca, con las palabras que usaría la memoria o el auditor"),
      ejercicio: z
        .number()
        .int()
        .min(1990)
        .max(2100)
        .optional()
        .describe("Un solo ejercicio. Sin esto se busca en todos los cargados"),
    })
    .strict(),

  async ejecutar({ nif, pregunta, ejercicio }, ctx) {
    const resultado = await consultarDocumentos(ctx.derechos, {
      nif,
      pregunta,
      ...(ejercicio !== undefined ? { ejercicio } : {}),
    });

    switch (resultado.estado) {
      case "sinSesion":
        return {
          paraElModelo: {
            hayDocumentos: false,
            motivo: "sinSesion",
            aviso: "Para leer las cuentas depositadas hace falta haber iniciado sesión. Díselo; no le ofrezcas comprar nada por esto.",
          },
        };
      case "sinDocumentos":
        return {
          paraElModelo: {
            hayDocumentos: false,
            motivo: "sinDocumentos",
            aviso:
              "De esta empresa no hay cuentas cargadas en la base de conocimiento: es una prueba con pocas empresas. Dilo tal cual y NO supongas lo que diría su memoria. Para cifras sigue valiendo consultar_balance.",
          },
        };
      case "sinEjercicio":
        return {
          paraElModelo: {
            hayDocumentos: false,
            motivo: "sinEjercicio",
            ejerciciosCargados: resultado.disponibles,
            aviso: `De ese ejercicio no hay cuentas cargadas. Las hay de ${resultado.disponibles.join(", ")}.`,
          },
        };
    }

    const { documentos, encontrados, conSemantica } = resultado;

    return {
      paraElModelo: {
        nif,
        razonSocial: documentos.find((d) => d.razonSocial)?.razonSocial,
        documentosCargados: documentos.map((d) => ({ ejercicio: d.ejercicio, documento: d.id, paginas: d.paginas })),
        pasajes: encontrados.map(({ pasaje: p }) => {
          const donde =
            p.seccion === "memoria" && p.numero !== undefined
              ? `nota ${p.numero} «${p.titulo}»`
              : p.numero !== undefined
                ? `apartado ${p.numero} «${p.titulo}»`
                : `«${p.titulo}»`;
          const paginas = p.paginaDesde === p.paginaHasta ? `pág. ${p.paginaDesde}` : `págs. ${p.paginaDesde}–${p.paginaHasta}`;
          return {
            cita: `${ETIQUETA[p.seccion]} ${p.ejercicio}, ${donde}, ${paginas} (${p.documentoId})`,
            ejercicio: p.ejercicio,
            texto: p.texto,
          };
        }),
        ...(conSemantica ? {} : { aviso: "Búsqueda solo por palabras: el modelo semántico no está disponible ahora." }),
        nota:
          "Responde SOLO con lo que dicen estos pasajes y cita cada afirmación con su «cita» (al menos ejercicio y nota). " +
          "Resume con tus palabras: puedes citar literalmente una frase corta, pero no copies pasajes enteros, porque el contenido no se puede reproducir. " +
          "Si los pasajes no responden a lo que se preguntó, dilo en vez de estirarlos. " +
          "No mezcles ejercicios. Las cifras que aparezcan aquí vienen del texto del documento y pueden tener errores de lectura: " +
          "si una cifra trae letras o símbolos donde van dígitos, di que no se lee bien y NO la reconstruyas. Para importes del balance, consultar_balance.",
      },
    };
  },
});
