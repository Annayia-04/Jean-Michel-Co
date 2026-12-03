import { exigerRh } from "../lib/fonctions-coupees";
import { max } from "drizzle-orm";
import { anonymize } from "../lib/anonymize";
import { CV_FORMATS_LABEL, MAX_FILE_MB, candidateCode } from "../lib/candidate-types";
import { getDb } from "./db/client";
import { candidates } from "./db/schema";
import { logEvent } from "./events";
import { UnsupportedFormatError, looksLikeCv, type CvContent } from "./documents";
import { readDocument } from "./ocr";

const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;

export type IngestResult = {
  fileName: string;
  ok: boolean;
  message: string;
  candidateId?: string;
  // Texte extrait : le CV attend sa relecture (sinon il est marqué illisible).
  toReview?: boolean;
};

type IngestInput = {
  campaignId: string;
  fileName: string;
  bytes: Uint8Array;
  source: "Dépôt PDF" | "Gmail";
  actorId: string | null;
  // Origine unique (mail + pièce jointe) : un même CV n'est jamais importé deux fois.
  sourceRef?: string | null;
};

// Traitement commun à un CV reçu (dépôt manuel ou Gmail) : contrôles, extraction du texte,
// anonymisation, enregistrement « à relire » et trace dans l'historique.
export async function ingestCv(input: IngestInput): Promise<IngestResult> {
  exigerRh();
  const { campaignId, fileName, bytes, source } = input;
  if (bytes.byteLength > MAX_FILE_BYTES) {
    return { fileName, ok: false, message: `Fichier trop lourd (${MAX_FILE_MB} Mo maximum).` };
  }
  const unsupported = `Format non pris en charge : ${CV_FORMATS_LABEL} uniquement.`;
  if (!looksLikeCv(bytes)) return { fileName, ok: false, message: unsupported };

  let cv: CvContent;
  try {
    // CV scanné : lu par OCR local.
    cv = await readDocument(bytes);
  } catch (error) {
    if (error instanceof UnsupportedFormatError)
      return { fileName, ok: false, message: unsupported };
    console.error(error);
    return { fileName, ok: false, message: "Fichier illisible ou protégé." };
  }

  const db = await getDb();
  const anon = anonymize(cv.text, fileName, cv.author);
  const created = await db.transaction(async (tx) => {
    // Numérotation unique dans tout l'outil (CAND-001, CAND-002…), toutes campagnes confondues.
    const [row] = await tx.select({ last: max(candidates.seq) }).from(candidates);
    const [inserted] = await tx
      .insert(candidates)
      .values({
        campaignId,
        seq: (row?.last ?? 0) + 1,
        source,
        fileName,
        fileData: bytes,
        originalText: cv.text,
        identity: anon.identity,
        maskedText: anon.masked,
        maskedItems: anon.items,
        status: cv.readable ? "a_relire" : "illisible",
        sourceRef: input.sourceRef ?? null,
      })
      .returning({ id: candidates.id, seq: candidates.seq });
    return inserted;
  });
  if (!created) return { fileName, ok: false, message: "Enregistrement impossible." };

  await logEvent(db, {
    type: "cv_recu",
    actorId: input.actorId,
    campaignId,
    candidateId: created.id,
    details: {
      code: candidateCode(created.seq),
      source: source === "Gmail" ? "Gmail" : "import de fichier",
    },
  });
  const n = anon.items.length;
  return {
    fileName,
    ok: true,
    candidateId: created.id,
    toReview: cv.readable,
    message: cv.readable
      ? `Anonymisé (${n} élément${n > 1 ? "s" : ""} masqué${n > 1 ? "s" : ""}).`
      : "Texte illisible (CV scanné ?) : à traiter manuellement.",
  };
}
