import { describe, expect, it } from "vitest";
import { DIMENSIONES, MODELO } from "@nia/semantica";
import { DERECHOS_ANONIMO, interpretarPlan } from "../derechos.js";
import { buscarPasajes, indexarTerminos, terminosDe, type PasajeIndexado } from "./busqueda.js";
import { accesoADocumentos } from "./derechos.js";
import { desdeBase64, Paquete } from "./paquete.js";

function vector(eje: number): Float32Array {
  const v = new Float32Array(DIMENSIONES);
  v[eje] = 1;
  return v;
}

function pasaje(titulo: string, texto: string, eje: number, extra: Partial<PasajeIndexado> = {}): PasajeIndexado {
  return {
    documentoId: "MRM1",
    ejercicio: 2023,
    seccion: "memoria",
    titulo,
    paginaDesde: 1,
    paginaHasta: 1,
    texto,
    vector: vector(eje),
    ...indexarTerminos(`${titulo}\n${texto}`),
    ...extra,
  };
}

describe("búsqueda híbrida", () => {
  const pasajes = [
    pasaje("Existencias", "Las existencias se valoran al coste de adquisición.", 0),
    pasaje("Provisiones y contingencias", "La sociedad mantiene avales ante terceros por litigios.", 1),
    pasaje("Hechos posteriores al cierre", "No se han producido hechos relevantes tras el cierre.", 2),
  ];

  it("el léxico encuentra términos exactos aunque vengan en plural o con acentos", () => {
    const [primero] = buscarPasajes(pasajes, { pregunta: "¿Tiene aval o litigio?" });
    expect(primero?.pasaje.titulo).toBe("Provisiones y contingencias");
    expect(primero?.via).toBe("lexica");
  });

  it("el título cuenta para el léxico", () => {
    const [primero] = buscarPasajes(pasajes, { pregunta: "hechos posteriores" });
    expect(primero?.pasaje.titulo).toBe("Hechos posteriores al cierre");
  });

  it("sin palabras en común, manda el vector", () => {
    const [primero] = buscarPasajes(pasajes, { pregunta: "zzz", vector: vector(2) });
    expect(primero?.pasaje.titulo).toBe("Hechos posteriores al cierre");
    expect(primero?.via).toBe("semantica");
  });

  it("lo que sale arriba en las dos listas gana", () => {
    const [primero] = buscarPasajes(pasajes, { pregunta: "existencias", vector: vector(0) });
    expect(primero).toMatchObject({ via: "ambas" });
    expect(primero?.pasaje.titulo).toBe("Existencias");
  });

  it("respeta el límite", () => {
    expect(buscarPasajes(pasajes, { pregunta: "x", vector: vector(0), limite: 2 })).toHaveLength(2);
  });

  it("las palabras vacías no puntúan", () => {
    expect(terminosDe("de la sociedad en el ejercicio")).toEqual([]);
  });
});

describe("derecho a los documentos (stub de la PoC)", () => {
  it("sin sesión no se lee nada", () => {
    expect(accesoADocumentos(DERECHOS_ANONIMO, "A46103834", 2023)).toEqual({
      permitido: false,
      motivo: "sinSesion",
    });
  });

  it("con el interruptor de pruebas encendido, también sin sesión", () => {
    expect(accesoADocumentos(DERECHOS_ANONIMO, "A46103834", 2023, { sinSesion: true })).toEqual({
      permitido: true,
    });
  });

  it("con sesión, sí", () => {
    expect(accesoADocumentos(interpretarPlan(7, undefined), "A46103834", 2023)).toEqual({ permitido: true });
  });
});

describe("paquete", () => {
  const base64 = (v: Float32Array) => Buffer.from(v.buffer).toString("base64");
  const valido = {
    formato: 1,
    modelo: MODELO,
    dimensiones: DIMENSIONES,
    documento: {
      id: "MRM011022099",
      nif: "A46103834",
      ejercicio: 2022,
      origen: "MRM011022099.pdf",
      paginas: 67,
      procesadoEn: "2026-09-26T10:00:00Z",
      calidad: {
        paginasConCapa: 67,
        paginasOcr: 0,
        paginasGiradas: 0,
        paginasSaltadas: 15,
        calidadMedia: 0.99,
        paginasDudosas: [],
      },
      indice: [],
    },
    pasajes: [
      { seccion: "memoria", numero: 1, titulo: "Actividad", paginaDesde: 41, paginaHasta: 41, texto: "x", vector: base64(vector(3)) },
    ],
  };

  it("acepta un paquete bien formado y los vectores vuelven intactos", () => {
    const r = Paquete.safeParse(valido);
    expect(r.success).toBe(true);
    expect(desdeBase64(valido.pasajes[0]!.vector)[3]).toBe(1);
  });

  it("rechaza vectores de otro modelo", () => {
    expect(Paquete.safeParse({ ...valido, modelo: "otro/modelo" }).success).toBe(false);
  });

  it("rechaza un vector de otra dimensión", () => {
    const corto = { ...valido.pasajes[0]!, vector: base64(new Float32Array(10)) };
    expect(Paquete.safeParse({ ...valido, pasajes: [corto] }).success).toBe(false);
  });

  it("rechaza campos que no conoce", () => {
    expect(Paquete.safeParse({ ...valido, extra: true }).success).toBe(false);
  });
});
