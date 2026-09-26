import { describe, expect, it } from "vitest";
import { estructurar } from "./estructura.js";
import type { PaginaLeida } from "./paginas.js";

function pagina(numero: number, textos: string[]): PaginaLeida {
  return {
    numero,
    tipo: "contenido",
    origen: "ocr",
    grados: 0,
    calidad: { palabras: 100, buenas: 100, indice: 1, enDiccionario: 100 },
    lineas: textos.map((texto) => ({ texto, negrita: false, tamano: 0, finBloque: true })),
  };
}

/**
 * Un texto distinto en cada página, y distinto en letras, no solo en números:
 * lo que se repite arriba o abajo en varias páginas se toma por cabecera y se
 * quita, y la comparación ignora los dígitos («Página 4 de 30»).
 */
const FRASES = [
  "La auditoría se ha realizado conforme a la normativa vigente.",
  "Hemos obtenido evidencia suficiente y adecuada.",
  "",
  "La sociedad se constituyó en Madrid y refina crudo.",
  "Las cuentas se han formulado a partir de los registros contables.",
  "El resultado se destina íntegramente a reservas voluntarias.",
  "Las ventas crecieron por el aumento de precios del crudo.",
  "No se han producido hechos relevantes tras el cierre.",
];
const relleno = (n: number) => FRASES[n - 1]!;

describe("estructurar", () => {
  // El orden de Endesa: auditoría, estados, memoria (con un título que no
  // empieza por «Memoria»), informe de gestión.
  const paginas = [
    pagina(1, ["INFORME DE AUDITORÍA DE CUENTAS ANUALES EMITIDO POR UN AUDITOR INDEPENDIENTE", "Opinión", relleno(1)]),
    pagina(2, ["Fundamento de la opinión", relleno(2), "Hemos auditado el balance, la cuenta de pérdidas y ganancias y la memoria."]),
    pagina(3, ["BALANCE AL 31 DE DICIEMBRE DE 2023", "Inmovilizado 1.234.567"]),
    pagina(4, ["REPSOL PETRÓLEO, S.A. — Cuentas anuales del ejercicio 2023", "1. Actividad de la empresa", relleno(4)]),
    pagina(5, ["2. Bases de presentación de las cuentas anuales", relleno(5)]),
    pagina(6, ["3. Aplicación de resultados", relleno(6)]),
    pagina(7, ["INFORME DE GESTIÓN DEL EJERCICIO 2023", "1. Evolución de los negocios", relleno(7)]),
    pagina(8, ["2. Hechos posteriores", relleno(8)]),
  ];

  const { secciones, zonas } = estructurar(paginas);

  it("reparte las páginas en zonas, y los estados no se indexan", () => {
    expect(zonas.map((z) => `${z.tipo} ${z.desde}-${z.hasta}`)).toEqual([
      "auditoria 1-2",
      "estados 3-3",
      "memoria 4-6",
      "gestion 7-8",
    ]);
    expect(secciones.some((s) => s.lineas.some((l) => l.pagina === 3))).toBe(false);
  });

  it("encuentra la memoria por sus notas aunque no se titule «Memoria»", () => {
    expect(secciones.filter((s) => s.tipo === "memoria").map((s) => s.numero)).toEqual([1, 2, 3]);
  });

  it("corta la auditoría por apartados, en su orden", () => {
    expect(secciones.filter((s) => s.tipo === "auditoria").map((s) => s.titulo)).toEqual([
      "Informe de auditoría",
      "Opinión",
      "Fundamento de la opinión",
    ]);
  });

  it("«el balance, la cuenta de pérdidas y ganancias» en un párrafo no abre los estados", () => {
    expect(zonas[0]).toMatchObject({ tipo: "auditoria", hasta: 2 });
  });

  it("numera los apartados del informe de gestión", () => {
    expect(secciones.filter((s) => s.tipo === "gestion").map((s) => [s.numero, s.titulo])).toEqual([
      [1, "Evolución de los negocios"],
      [2, "Hechos posteriores"],
    ]);
  });
});
