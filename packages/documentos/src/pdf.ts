import * as mupdf from "mupdf";

/**
 * Lectura del PDF con MuPDF (en WebAssembly, sin binarios nativos).
 *
 * Se eligió frente a pypdf y pdf.js por lo que se vio en los documentos reales:
 * conserva los espacios entre palabras donde pypdf los pierde
 * («Deudorescomercialesyotrascuentasacobrar»), da la fuente de cada línea —que
 * es la señal de título del detector— y renderiza la página para el OCR sin
 * depender de un canvas nativo.
 */

export interface LineaPdf {
  texto: string;
  negrita: boolean;
  tamano: number;
  /** Última línea de su bloque: casi siempre, fin de párrafo. */
  finBloque: boolean;
}

export interface PaginaPdf {
  /** Empieza en 1, como la ve quien abre el PDF. */
  numero: number;
  lineas: LineaPdf[];
  /**
   * Una imagen cubre casi toda la página: es un escaneo. Puede tener capa de
   * texto encima —la que pone el escáner o quien lo depositó—, pero entonces es
   * un OCR ajeno, no texto nativo.
   */
  escaneada: boolean;
  caracteres: number;
}

interface BloqueJson {
  type: string;
  bbox: { x: number; y: number; w: number; h: number };
  lines?: Array<{
    text: string;
    font: { name: string; weight: string; size: number };
  }>;
}

/**
 * A partir de esta fracción de la página cubierta por imágenes, es un escaneo.
 *
 * Se suma la superficie de TODAS las imágenes: algunos depósitos traen cada
 * página escaneada cortada en unas sesenta franjas horizontales de un 1 % cada
 * una. Mirando solo la mayor, Mercadona 2015 salía con 65 páginas «vacías».
 */
const COBERTURA_ESCANEO = 0.5;

export interface DocumentoPdf {
  paginas: number;
  leer(numero: number): PaginaPdf;
  /** PNG en escala de grises. `grados` gira la página antes de rasterizarla. */
  renderizar(numero: number, opciones?: { grados?: number; ppp?: number }): Uint8Array;
}

export function abrirPdf(datos: Uint8Array): DocumentoPdf {
  const documento = mupdf.Document.openDocument(datos, "application/pdf");

  return {
    paginas: documento.countPages(),

    leer(numero) {
      const pagina = documento.loadPage(numero - 1);
      const [x0, y0, x1, y1] = pagina.getBounds();
      const area = Math.max(1, (x1 - x0) * (y1 - y0));

      const texto = pagina.toStructuredText("preserve-whitespace,preserve-images");
      const bloques = (JSON.parse(texto.asJSON()) as { blocks: BloqueJson[] }).blocks;

      // En orden de lectura, no en el del flujo del PDF. La capa de texto de un
      // escaneo no tiene por qué seguirlo: en la auditoría de Mercadona el título
      // «Opinión» venía el último de su página, y su texto habría acabado debajo
      // de «Cuestiones clave». Se ordena por altura (con tres puntos de margen
      // para lo que está en la misma línea) y luego de izquierda a derecha.
      bloques.sort((p, q) => Math.round(p.bbox.y / 3) - Math.round(q.bbox.y / 3) || p.bbox.x - q.bbox.x);

      let cubierta = 0;
      const lineas: LineaPdf[] = [];
      for (const bloque of bloques) {
        if (bloque.type === "image") {
          cubierta += (bloque.bbox.w * bloque.bbox.h) / area;
          continue;
        }
        const antes = lineas.length;
        for (const linea of bloque.lines ?? []) {
          const limpio = linea.text.replace(/\s+/g, " ").trim();
          if (!limpio) continue;
          lineas.push({
            texto: limpio,
            negrita: linea.font.weight === "bold" || /bold|black|heavy/i.test(linea.font.name),
            tamano: Math.round(linea.font.size * 10) / 10,
            finBloque: false,
          });
        }
        if (lineas.length > antes) lineas[lineas.length - 1]!.finBloque = true;
      }
      texto.destroy();
      pagina.destroy();

      return {
        numero,
        lineas,
        escaneada: cubierta >= COBERTURA_ESCANEO,
        caracteres: lineas.reduce((s, l) => s + l.texto.length, 0),
      };
    },

    renderizar(numero, { grados = 0, ppp = 300 } = {}) {
      const pagina = documento.loadPage(numero - 1);
      const escala = ppp / 72;
      const matriz = mupdf.Matrix.concat(mupdf.Matrix.scale(escala, escala), mupdf.Matrix.rotate(grados));
      const mapa = pagina.toPixmap(matriz, mupdf.ColorSpace.DeviceGray, false, true);
      const png = mapa.asPNG();
      mapa.destroy();
      pagina.destroy();
      return png;
    },
  };
}
