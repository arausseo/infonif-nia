import { describe, expect, it } from "vitest";
import { detectarApartadosNumerados, detectarNotas, type Linea } from "./notas.js";

/**
 * Cada caso sale de un documento real donde el detector fallaba antes de tener
 * la regla que prueba.
 */

function lineas(textos: Array<string | [string, { pagina?: number; senal?: boolean }]>): Linea[] {
  return textos.map((t) =>
    typeof t === "string"
      ? { pagina: 1, senal: true, texto: t }
      : { pagina: t[1].pagina ?? 1, senal: t[1].senal ?? true, texto: t[0] },
  );
}

/** Como en un documento real: cada encabezado lleva texto debajo. Sin él, tres seguidos son un índice. */
function intercalar(ls: Linea[]): Linea[] {
  return ls.flatMap((l) => [l, { pagina: l.pagina, senal: false, texto: "Texto de la nota." }]);
}

const numeros = (ls: Linea[]) => detectarNotas(intercalar(ls)).map((n) => n.numero);

describe("detectarNotas", () => {
  it("empieza en la nota 1 de actividad: lo de antes no cuenta", () => {
    const notas = detectarNotas(
      lineas([
        "1. Balance de situación",
        "2. Cuenta de pérdidas y ganancias",
        "1. Actividad de la empresa",
        "Texto de la actividad.",
        "2. Bases de presentación de las cuentas anuales",
      ]),
    );
    expect(notas.map((n) => [n.numero, n.canonica])).toEqual([
      [1, "Actividad de la empresa"],
      [2, "Bases de presentación de las cuentas anuales"],
    ]);
  });

  it("«Sociedad» vale por «empresa» en la nota 1", () => {
    expect(numeros(lineas(["1. Actividad de la Sociedad"]))).toEqual([1]);
  });

  it("exige el marcador aprendido: las sublistas con otro formato no entran", () => {
    expect(
      numeros(
        lineas([
          "1.- Actividad de la empresa",
          "2.- Bases de presentación de las cuentas anuales",
          "3) Clasificación de los activos",
          "3.- Aplicación de resultados",
        ]),
      ),
    ).toEqual([1, 2, 3]);
  });

  it("la secuencia manda: los apartados numerados dentro de una nota no se cuelan", () => {
    expect(
      numeros(
        lineas([
          "1. Actividad de la empresa",
          "2. Bases de presentación de las cuentas anuales",
          "3. Aplicación de resultados",
          "4. Normas de registro y valoración",
          "1. Inmovilizado intangible",
          "2. Inmovilizado material",
          "5. Inmovilizado intangible",
        ]),
      ),
    ).toEqual([1, 2, 3, 4, 5]);
  });

  it("lee la coma del OCR como punto", () => {
    expect(
      numeros(
        lineas([
          "1. Actividad de la empresa",
          "2. Bases de presentación de las cuentas anuales.",
          "3, Regulación sectorial.",
        ]),
      ),
    ).toEqual([1, 2, 3]);
  });

  it("admite ruido delante del número", () => {
    expect(
      numeros(lineas(["1. Actividad de la empresa", "*2.Bases de presentación de las cuentas anuales"])),
    ).toEqual([1, 2]);
  });

  it("una nota sin leer deja hueco, y no renumera las siguientes", () => {
    expect(
      numeros(
        lineas([
          "1. Actividad de la empresa",
          "2. Bases de presentación de las cuentas anuales",
          "4. Normas de registro y valoración",
          "5. Inmovilizado material",
        ]),
      ),
    ).toEqual([1, 2, 4, 5]);
  });

  it("el hueco exige que el título EMPIECE por el canónico", () => {
    // Pasó en Endesa 2020: un apartado de la nota 5 con número 7.
    expect(
      numeros(
        lineas([
          "1. Actividad de la empresa",
          "2. Bases de presentación de las cuentas anuales",
          "3. Aplicación de resultados",
          "4. Normas de registro y valoración",
          "5. Inmovilizado material",
          "7. Clasificación de los activos financieros",
          "6. Combinaciones de negocios",
        ]),
      ),
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("corrige un dígito mal leído en números de dos cifras", () => {
    const previas = [
      "Actividad de la empresa",
      "Bases de presentación de las cuentas anuales",
      "Aplicación de resultados",
      "Normas de registro y valoración",
      "Inmovilizado material",
      "Inversiones inmobiliarias",
      "Inmovilizado intangible",
      "Arrendamientos y otras operaciones de naturaleza similar",
      "Activos financieros",
      "Existencias",
      "Moneda extranjera",
      "Fondos propios",
      "Pasivos financieros",
      "Situación fiscal",
    ].map((t, i) => `${i + 1}. ${t}`);
    const notas = detectarNotas(intercalar(lineas([...previas, "45. Provisiones y contingencias"])));
    expect(notas.at(-1)).toMatchObject({ numero: 15, canonica: "Provisiones y contingencias" });
  });

  it("une el número suelto con el título de la línea siguiente", () => {
    const notas = detectarNotas(lineas(["1. Actividad de la empresa", "2.", "Bases de presentación de las cuentas anuales"]));
    expect(notas.at(-1)).toMatchObject({ numero: 2, desde: 1, hasta: 2 });
  });

  it("un número de página no se traga la línea de la página siguiente", () => {
    expect(
      numeros(
        lineas([
          ["1. Actividad de la empresa", { pagina: 1 }],
          ["17", { pagina: 1 }],
          ["2. Bases de presentación de las cuentas anuales", { pagina: 2 }],
        ]),
      ),
    ).toEqual([1, 2]);
  });

  it("admite notas propias de la empresa, pero no filas de tabla de una palabra", () => {
    const notas = detectarNotas(
      lineas([
        "1. Actividad de la empresa",
        "2. Bases de presentación de las cuentas anuales",
        "3. Total",
        "3. Arrendamientos operativos de locales",
      ]),
    );
    expect(notas.at(-1)).toMatchObject({ numero: 3, canonica: undefined });
  });

  it("un índice sin puntos de relleno no se come la secuencia", () => {
    // Repsol: «(1) ACTIVIDAD DE LA EMPRESA» … y las páginas en otra columna.
    const notas = detectarNotas(
      lineas([
        "ÍNDICE",
        "(1) ACTIVIDAD DE LA EMPRESA",
        "(2) BASES DE PRESENTACIÓN",
        "(3) APLICACIÓN DEL RESULTADO",
        "(4) NORMAS DE REGISTRO Y VALORACIÓN",
        "11",
        "(1) ACTIVIDAD DE LA EMPRESA",
        "Repsol Petróleo, S.A. se constituyó en 1949.",
        "(2) BASES DE PRESENTACIÓN",
        "Estas cuentas se han formulado…",
      ]),
    );
    expect(notas.map((n) => [n.numero, n.desde])).toEqual([
      [1, 6],
      [2, 8],
    ]);
  });

  it("una nota propia cede el número a la canónica que aparece después", () => {
    const notas = detectarNotas(
      intercalar(
        lineas([
          "1. Actividad de la empresa",
          "2. Bases de presentación de las cuentas anuales",
          "3. Regulación sectorial",
          "4. Una Administración para el siglo XXI",
          "4. Aplicación de resultados",
          "5. Normas de registro y valoración",
        ]),
      ),
    );
    expect(notas.map((n) => [n.numero, n.canonica])).toEqual([
      [1, "Actividad de la empresa"],
      [2, "Bases de presentación de las cuentas anuales"],
      [3, "Regulación sectorial"],
      [4, "Aplicación de resultados"],
      [5, "Normas de registro y valoración"],
    ]);
  });

  it("admite la raya entre número y título", () => {
    expect(
      numeros(lineas(["1. Actividad de la empresa", "2. — Bases de presentación de las cuentas anuales"])),
    ).toEqual([1, 2]);
  });

  it("un salto de dos deja hueco: no se renumera como si fuera un dígito mal leído", () => {
    const previas = [
      "Actividad de la empresa",
      "Bases de presentación de las cuentas anuales",
      "Aplicación de resultados",
      "Normas de registro y valoración",
      "Inmovilizado intangible",
      "Inmovilizado material",
      "Inversiones inmobiliarias",
      "Existencias",
      "Moneda extranjera",
      "Arrendamientos y otras operaciones de naturaleza similar",
    ].map((t, i) => `${i + 1}. ${t}`);
    const notas = detectarNotas(intercalar(lineas([...previas, "13. Instrumentos financieros derivados"])));
    expect(notas.at(-1)).toMatchObject({ numero: 13, canonica: "Instrumentos financieros derivados" });
  });

  it("salta las líneas de índice", () => {
    expect(
      numeros(
        lineas([
          "1. Actividad de la empresa ........................ 3",
          "1. Actividad de la empresa",
        ]),
      ),
    ).toEqual([1]);
  });

  it("donde hay tipografía, un título sin señal no es título", () => {
    expect(
      numeros(
        lineas([
          "1. Actividad de la empresa",
          ["2. Bases de presentación de las cuentas anuales", { senal: false }],
        ]),
      ),
    ).toEqual([1]);
  });
});

describe("detectarApartadosNumerados", () => {
  it("encuentra una secuencia sin necesitar títulos canónicos", () => {
    const apartados = detectarApartadosNumerados(
      lineas(["1. Evolución de los negocios", "texto", "2. Acontecimientos posteriores al cierre"]),
    );
    expect(apartados.map((a) => a.numero)).toEqual([1, 2]);
  });

  it("con menos de dos apartados, no hay estructura", () => {
    expect(detectarApartadosNumerados(lineas(["1. Evolución de los negocios"]))).toEqual([]);
  });
});
