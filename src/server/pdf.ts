import { getDocumentProxy, getMeta } from "unpdf";

export function isPdf(bytes: Uint8Array) {
  // Signature « %PDF » au début du fichier.
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

type TextItem = { str: string; hasEOL?: boolean; transform: number[] };

// Nettoyage commun à tous les formats : espaces insécables, espaces multiples, lignes vides.
export function cleanText(raw: string) {
  return raw
    .replace(/\r/g, "")
    .replaceAll(String.fromCharCode(160), " ") // espaces insécables
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Extrait le texte d'un CV PDF en conservant les lignes (indispensable pour repérer le nom en en-tête).
// Les lignes sont reconstruites d'après la position verticale de chaque morceau de texte.
// Un PDF scanné (image seule) renvoie un texte vide ou presque.
export async function readPdf(bytes: Uint8Array) {
  // Copie : pdf.js peut détacher le tampon, qui est ensuite enregistré en base.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  const lines: string[] = [];
  // Texte de chaque page, pour repérer les pages scannées d'un PDF mixte (voir ocr.ts).
  const pageTexts: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const debutPage = lines.length;
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let line = "";
    let lastY: number | null = null;
    for (const raw of content.items) {
      if (!("str" in raw)) continue;
      const item = raw as TextItem;
      const y = item.transform[5] ?? 0;
      if (lastY !== null && Math.abs(y - lastY) > 2 && line) {
        lines.push(line);
        line = "";
      }
      line += item.str;
      lastY = y;
      if (item.hasEOL) {
        lines.push(line);
        line = "";
        lastY = null;
      }
    }
    if (line) lines.push(line);
    pageTexts.push(cleanText(lines.slice(debutPage).join("\n")));
    lines.push("");
  }

  let author = "";
  try {
    const meta = await getMeta(pdf);
    author = typeof meta.info["Author"] === "string" ? meta.info["Author"] : "";
  } catch {
    // Métadonnées absentes ou illisibles : sans importance.
  }
  const pages = pdf.numPages;

  const cleaned = cleanText(lines.join("\n"));
  return {
    text: cleaned,
    author,
    pages,
    pageTexts,
    readable: cleaned.replace(/\s/g, "").length >= 200,
  };
}
