import { strFromU8, unzipSync } from "fflate";
import { cleanText, isPdf, readPdf } from "./pdf";

// Lecture du texte d'un CV, quel que soit son format : PDF, Word (.docx et ancien .doc) ou
// LibreOffice (.odt). Le format est reconnu par la signature du fichier, pas par son nom.
// Les en-têtes de page passent avant le corps : le nom du candidat s'y trouve souvent, et
// l'anonymisation le cherche en haut du CV.

export type CvContent = { text: string; author: string; readable: boolean };

// Garde-fou contre les archives piégées : une partie XML plus lourde est ignorée.
const MAX_PART_BYTES = 30 * 1024 * 1024;

export class UnsupportedFormatError extends Error {}

const isOle = (b: Uint8Array) => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

// Premier tri, avant toute lecture : PDF, document Word ou archive (docx, odt).
export function looksLikeCv(bytes: Uint8Array) {
  return isPdf(bytes) || isOle(bytes) || isZip(bytes);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const hex = entity[1] === "x" || entity[1] === "X";
      const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

// Word (WordprocessingML) : un paragraphe par ligne. Les textes de secours des zones de texte
// (mc:Fallback), les codes de champ et le texte supprimé en mode révision sont écartés.
function wordXmlToText(xml: string) {
  return decodeXml(
    xml
      .replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "")
      .replace(/<w:(instrText|delText)\b[^>]*>[\s\S]*?<\/w:\1>/g, "")
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<[^>]+>/g, ""),
  );
}

// LibreOffice (OpenDocument) : même principe ; commentaires et suivi des modifications écartés.
function odfXmlToText(xml: string) {
  return decodeXml(
    xml
      .replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, "")
      .replace(/<text:tracked-changes\b[\s\S]*?<\/text:tracked-changes>/g, "")
      .replace(/<text:tab\/>/g, "\t")
      .replace(/<text:line-break\/>/g, "\n")
      .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_, n?: string) =>
        " ".repeat(Math.min(Number(n ?? 1), 50)),
      )
      .replace(/<\/text:(?:p|h)>/g, "\n")
      .replace(/<\/table:table-cell>/g, "\t")
      .replace(/<[^>]+>/g, ""),
  );
}

function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Record<string, string> {
  const files = unzipSync(bytes, {
    filter: (file) => wanted(file.name) && file.originalSize <= MAX_PART_BYTES,
  });
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)]));
}

const firstMatch = (pattern: RegExp, xml = "") => decodeXml(pattern.exec(xml)?.[1] ?? "").trim();

function readDocx(parts: Record<string, string>) {
  const names = Object.keys(parts).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const headers = names.filter((n) => /^word\/header\d*\.xml$/.test(n));
  const footers = names.filter((n) => /^word\/footer\d*\.xml$/.test(n));
  const text = [...headers, "word/document.xml", ...footers]
    .map((n) => wordXmlToText(parts[n] ?? ""))
    .join("\n");
  return {
    text,
    author: firstMatch(/<dc:creator>([\s\S]*?)<\/dc:creator>/, parts["docProps/core.xml"]),
  };
}

function readOdt(parts: Record<string, string>) {
  const styles = parts["styles.xml"] ?? "";
  const pick = (tag: string) =>
    [...styles.matchAll(new RegExp(`<style:${tag}\\b[^>]*>([\\s\\S]*?)</style:${tag}>`, "g"))].map(
      (m) => m[1] ?? "",
    );
  const body = /<office:body>([\s\S]*?)<\/office:body>/.exec(parts["content.xml"] ?? "")?.[1] ?? "";
  const text = [...pick("header"), body, ...pick("footer")].map(odfXmlToText).join("\n");
  const meta = parts["meta.xml"];
  const author =
    firstMatch(/<meta:initial-creator>([\s\S]*?)<\/meta:initial-creator>/, meta) ||
    firstMatch(/<dc:creator>([\s\S]*?)<\/dc:creator>/, meta);
  return { text, author };
}

async function readDoc(bytes: Uint8Array) {
  // Chargée à la demande : seuls les anciens fichiers Word en ont besoin.
  const { default: WordExtractor } = await import("word-extractor");
  const doc = await new WordExtractor().extract(Buffer.from(bytes));
  const text = [
    doc.getHeaders({ includeFooters: false }),
    doc.getBody(),
    doc.getTextboxes({ includeHeadersAndFooters: false, includeBody: true }),
    doc.getFooters(),
  ].join("\n");
  return { text, author: "" };
}

function finish(raw: { text: string; author: string }): CvContent {
  const text = cleanText(raw.text);
  return { text, author: raw.author, readable: text.replace(/\s/g, "").length >= 200 };
}

export async function readCv(bytes: Uint8Array): Promise<CvContent> {
  if (isPdf(bytes)) {
    const pdf = await readPdf(bytes);
    return { text: pdf.text, author: pdf.author, readable: pdf.readable };
  }
  if (isOle(bytes)) return finish(await readDoc(bytes));
  if (isZip(bytes)) {
    const parts = unzip(
      bytes,
      (n) =>
        n === "word/document.xml" ||
        /^word\/(?:header|footer)\d*\.xml$/.test(n) ||
        n === "docProps/core.xml" ||
        n === "mimetype" ||
        n === "content.xml" ||
        n === "styles.xml" ||
        n === "meta.xml",
    );
    if (parts["word/document.xml"] !== undefined) return finish(readDocx(parts));
    // Texte OpenDocument, y compris ses variantes (modèle, page web enregistrée par Writer…).
    if ((parts["mimetype"] ?? "").trim().startsWith("application/vnd.oasis.opendocument.text")) {
      return finish(readOdt(parts));
    }
  }
  throw new UnsupportedFormatError("Format non pris en charge.");
}
