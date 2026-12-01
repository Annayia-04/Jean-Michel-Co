import { readCv, type CvContent } from "./documents";
import { cleanText, isPdf } from "./pdf";

// Lecture des documents scannés et des photos par OCR, entièrement en local : moteur Tesseract
// (WebAssembly) et modèle français installés dans node_modules, sans aucun téléchargement à
// l'utilisation, et sans cache écrit sur le disque.

const MAX_PAGES = 15;

export function isImage(bytes: Uint8Array) {
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return png || jpg;
}

async function recognize(images: Uint8Array[]) {
  const { createWorker } = await import("tesseract.js");
  // Import visible par la construction : le paquet du modèle est ainsi copié avec le serveur (Vercel).
  const { default: fra } = await import("@tesseract.js-data/fra");
  const worker = await createWorker("fra", 1, {
    langPath: fra.langPath,
    gzip: fra.gzip,
    cacheMethod: "none",
  });
  try {
    const pages: string[] = [];
    for (const image of images) {
      const { data } = await worker.recognize(Buffer.from(image));
      pages.push(data.text);
    }
    return cleanText(pages.join("\n\n"));
  } finally {
    await worker.terminate();
  }
}

async function pdfPagesAsImages(bytes: Uint8Array) {
  const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  const images: Uint8Array[] = [];
  for (let p = 1; p <= Math.min(pdf.numPages, MAX_PAGES); p++) {
    const png = await renderPageAsImage(pdf, p, {
      canvasImport: () => import("@napi-rs/canvas"),
      scale: 2,
    });
    images.push(new Uint8Array(png));
  }
  return { images, truncated: pdf.numPages > MAX_PAGES };
}

export type ReadResult = CvContent & { ocr: boolean; truncated?: boolean };

// Texte d'un document : extraction directe, puis OCR si le PDF n'a pas de texte (scan) ou si
// c'est une photo (PNG, JPEG).
export async function readDocument(bytes: Uint8Array): Promise<ReadResult> {
  if (isImage(bytes)) {
    const text = await recognize([bytes]);
    return { text, author: "", readable: text.replace(/\s/g, "").length >= 50, ocr: true };
  }
  const direct = await readCv(bytes);
  if (direct.readable || !isPdf(bytes)) return { ...direct, ocr: false };
  const { images, truncated } = await pdfPagesAsImages(bytes);
  const text = await recognize(images);
  return {
    text,
    author: direct.author,
    readable: text.replace(/\s/g, "").length >= 200,
    ocr: true,
    truncated,
  };
}
