import { describe, expect, it } from "vitest";
import { parrafos, repararCifras, trocear } from "./pasajes.js";

describe("repararCifras", () => {
  it("cambia D y O por cero dentro de un importe", () => {
    expect(repararCifras("Entre uno y cinco años 88D.502 804.342")).toBe("Entre uno y cinco años 880.502 804.342");
    expect(repararCifras("total 1.0D7.514")).toBe("total 1.007.514");
    expect(repararCifras("268.8O6")).toBe("268.806");
  });

  it("no toca palabras ni cifras cortas", () => {
    expect(repararCifras("DOO.DOD y la nota D.1")).toBe("DOO.DOD y la nota D.1");
    expect(repararCifras("Ernst & Young, OCDE")).toBe("Ernst & Young, OCDE");
  });
});

describe("parrafos y trocear", () => {
  it("une líneas cortadas y deshace el guion de final de línea", () => {
    const ps = parrafos([
      { pagina: 3, texto: "La sociedad mantiene contra-", finBloque: false },
      { pagina: 3, texto: "tos de arrendamiento", finBloque: false },
      { pagina: 4, texto: "a largo plazo.", finBloque: true },
      { pagina: 4, texto: "Otro párrafo.", finBloque: true },
    ]);
    expect(ps).toEqual([
      { texto: "La sociedad mantiene contratos de arrendamiento a largo plazo.", desde: 3, hasta: 4 },
      { texto: "Otro párrafo.", desde: 4, hasta: 4 },
    ]);
  });

  it("cada pasaje lleva su sección, su nota y sus páginas", () => {
    const linea = (pagina: number) => ({ pagina, texto: "x".repeat(700), finBloque: true });
    const pasajes = trocear({ tipo: "memoria", numero: 9, titulo: "Activos financieros", lineas: [linea(10), linea(11), linea(12)] });
    expect(pasajes.length).toBeGreaterThan(1);
    expect(pasajes[0]).toMatchObject({ seccion: "memoria", numero: 9, titulo: "Activos financieros", paginaDesde: 10 });
    expect(pasajes.every((p) => p.texto.length <= 1_800)).toBe(true);
  });
});
