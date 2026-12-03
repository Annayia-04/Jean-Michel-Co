import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readCv, type CvContent } from "./documents";
import { cleanText, isPdf, readPdf } from "./pdf";

// Lecture des documents scannés et des photos par OCR, entièrement en local : moteur Tesseract
// (WebAssembly) et modèle français installés dans node_modules, sans aucun téléchargement à
// l'utilisation, et sans cache écrit sur le disque.

const MAX_PAGES = 15;

export function isImage(bytes: Uint8Array) {
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return png || jpg;
}

async function recognizePages(images: Uint8Array[]) {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("fra", 1, { ...cheminOcr(), cacheMethod: "none" });
  try {
    const pages: string[] = [];
    for (const image of images) {
      const { data } = await worker.recognize(Buffer.from(image));
      pages.push(cleanText(data.text));
    }
    return pages;
  } finally {
    await worker.terminate();
  }
}

async function recognize(images: Uint8Array[]) {
  return cleanText((await recognizePages(images)).join("\n\n"));
}

// Une page « sans texte » : moins de 30 caractères visibles (numéro de page, en-tête seul).
const PAGE_VIDE = 30;

// En développement, le moteur et le modèle vivent dans node_modules. Dans le serveur compilé,
// `import.meta.url` désigne `_libs/`, et `scripts/preparer-runtime.mjs` y a copié le moteur et
// `fra.traineddata.gz` : `createRequire` ne résout plus les paquets, il faut donc lire le dossier.
function cheminOcr(): { langPath: string; corePath: string; gzip: boolean } {
  const local = join(dirname(fileURLToPath(import.meta.url)), "tesseract");
  if (existsSync(join(local, "fra.traineddata.gz")))
    return { langPath: local, corePath: local, gzip: true };
  const paquet = createRequire(import.meta.url);
  const fra = paquet("@tesseract.js-data/fra") as { langPath: string; gzip: boolean };
  const noyau = dirname(paquet.resolve("tesseract.js-core/package.json"));
  return { langPath: fra.langPath, corePath: noyau, gzip: fra.gzip };
}

// Rend en images les pages demandées (numéros à partir de 1).
async function pdfPagesAsImages(bytes: Uint8Array, numeros: number[]) {
  const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  const images: Uint8Array[] = [];
  for (const p of numeros) {
    const png = await renderPageAsImage(pdf, p, {
      canvasImport: () => import("@napi-rs/canvas"),
      scale: 2,
    });
    images.push(new Uint8Array(png));
  }
  return images;
}

export type ReadResult = CvContent & { ocr: boolean; truncated?: boolean };

// Texte d'un document : extraction directe, OCR des pages sans texte, ou OCR d'une photo.
// PDF mixte (directive du 3 décembre, § 5.5) : chaque page sans texte est lue par OCR et remise à
// sa place, au lieu d'ignorer les pages scannées dès que le reste du document a assez de texte.
// Au-delà de MAX_PAGES pages à lire par OCR, le document est marqué incomplet (truncated).
export async function readDocument(bytes: Uint8Array): Promise<ReadResult & { pagesOcr?: number }> {
  if (isImage(bytes)) {
    const text = await recognize([bytes]);
    return { text, author: "", readable: text.replace(/\s/g, "").length >= 50, ocr: true };
  }
  if (!isPdf(bytes)) return { ...(await readCv(bytes)), ocr: false };
  const pdf = await readPdf(bytes);
  const vides = pdf.pageTexts.flatMap((t, i) =>
    t.replace(/\s/g, "").length < PAGE_VIDE ? [i] : [],
  );
  if (!vides.length)
    return { text: pdf.text, author: pdf.author, readable: pdf.readable, ocr: false };
  const lues = vides.slice(0, MAX_PAGES);
  const textes = await recognizePages(
    await pdfPagesAsImages(
      bytes,
      lues.map((i) => i + 1),
    ),
  );
  const pages = [...pdf.pageTexts];
  lues.forEach((i, k) => {
    pages[i] = textes[k] ?? "";
  });
  const text = cleanText(pages.join("\n\n"));
  return {
    text,
    author: pdf.author,
    readable: text.replace(/\s/g, "").length >= 200,
    ocr: true,
    pagesOcr: lues.length,
    truncated: vides.length > MAX_PAGES,
  };
}
