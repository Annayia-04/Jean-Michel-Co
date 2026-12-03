import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from "docx";

// Nouveau document à partir de la réponse de l'IA (avenant, contrat pour un nouveau salarié) :
// étiquettes remplacées par les valeurs choisies, champs « {{À COMPLÉTER : …}} » remplis, puis
// export Word. Les propriétés du fichier ne contiennent aucun nom de personne (auteur = organisation).

export const PLACEHOLDER = /\{\{\s*(?:À|A)\s+COMPL[ÉE]TER\s*:?\s*([^}]*?)\s*\}\}/giu;
const LABEL = /\[\s*([A-Za-z_]+_\d+(?:_NOM)?)\s*\]/g;
export const BLANK = "________________";

export function placeholdersOf(text: string) {
  return [
    ...new Set([...text.matchAll(PLACEHOLDER)].map((m) => (m[1] ?? "").trim() || "information")),
  ];
}

export function fillDocument(
  text: string,
  labels: Record<string, string>,
  fields: Record<string, string>,
) {
  return text
    .replace(LABEL, (m, label: string) => {
      const v = labels[label.toUpperCase()];
      return v === undefined ? m : v.trim() || BLANK;
    })
    .replace(
      PLACEHOLDER,
      (_m, desc: string) => fields[(desc ?? "").trim() || "information"]?.trim() || BLANK,
    );
}

// Ce qui ne doit plus figurer dans le document final.
export function remainingMarkers(text: string) {
  return {
    labels: [...new Set([...text.matchAll(LABEL)].map((m) => m[1] ?? ""))],
    placeholders: [...text.matchAll(PLACEHOLDER)].length,
  };
}

// Gras **texte** du Markdown rendu par l'IA.
function runs(line: string, bold = false) {
  return line
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**")
        ? new TextRun({ text: part.slice(2, -2), bold: true })
        : new TextRun({ text: part.replace(/\*\*/g, ""), bold }),
    );
}

export function buildDocx(text: string, meta: { title: string; organisation: string }) {
  const children: Paragraph[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      children.push(new Paragraph({}));
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level = heading[1]!.length;
      children.push(
        new Paragraph({
          children: runs(heading[2]!.replace(/\*\*/g, ""), true),
          heading:
            level === 1
              ? HeadingLevel.HEADING_1
              : level === 2
                ? HeadingLevel.HEADING_2
                : HeadingLevel.HEADING_3,
          alignment: level === 1 ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: { before: 200, after: 100 },
        }),
      );
      continue;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (bullet) {
      children.push(new Paragraph({ children: runs(bullet[1]!), bullet: { level: 0 } }));
      continue;
    }
    // « Article 3 - Période d'essai » ou ligne en majuscules : titre de section.
    const isSection =
      /^\s*(?:\*\*)?(?:article|titre|chapitre)\s+\d+/i.test(line) ||
      (line === line.toUpperCase() && /\p{L}{3}/u.test(line));
    children.push(
      new Paragraph({
        children: runs(line, isSection),
        spacing: { before: isSection ? 160 : 0, after: 80 },
        alignment: AlignmentType.JUSTIFIED,
      }),
    );
  }
  return new Document({
    creator: meta.organisation,
    lastModifiedBy: meta.organisation,
    title: meta.title,
    description: "Document préparé avec le Sas IA",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children }],
  });
}

export async function docxBlob(text: string, meta: { title: string; organisation: string }) {
  return Packer.toBlob(buildDocx(text, meta));
}
