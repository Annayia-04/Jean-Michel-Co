import { exigerGmail, GMAIL_ACTIF } from "../lib/fonctions-coupees";
import { and, desc, eq } from "drizzle-orm";
import { DOC_TYPES, type DocType } from "../lib/sas";
import { getDb } from "./db/client";
import { campaigns, mailSuggestions } from "./db/schema";
import { ingestCv } from "./ingest";
import { receiveDocument } from "./sas";

// Suggestions d'import issues de la boîte Gmail : la personne valide chaque pièce jointe.
// - CV d'un libellé de campagne : importé dans la campagne (à relire dans l'espace RH) ;
// - autre document : ouvert dans le Sas pour la relecture, puis enregistré comme d'habitude.

const isDocType = (t: string): t is DocType => t in DOC_TYPES;

export async function listSuggestions() {
  // Gmail coupé : les suggestions déjà en base (relèves d'avant la coupure) ne sont plus
  // proposées, ni à l'écran ni à l'assistant (outil lister_mails).
  if (!GMAIL_ACTIF) return [];
  const db = await getDb();
  const rows = await db
    .select({
      id: mailSuggestions.id,
      fileName: mailSuggestions.fileName,
      fromAddress: mailSuggestions.fromAddress,
      subject: mailSuggestions.subject,
      receivedAt: mailSuggestions.receivedAt,
      docType: mailSuggestions.docType,
      campaignId: mailSuggestions.campaignId,
      campaignTitle: campaigns.title,
    })
    .from(mailSuggestions)
    .leftJoin(campaigns, eq(campaigns.id, mailSuggestions.campaignId))
    .where(eq(mailSuggestions.status, "proposee"))
    .orderBy(desc(mailSuggestions.receivedAt))
    .limit(100);
  return rows.map((r) => ({
    ...r,
    docType: isDocType(r.docType) ? r.docType : ("autre" as DocType),
    receivedAt: r.receivedAt?.toISOString() ?? null,
  }));
}

async function pending(id: string) {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(mailSuggestions)
    .where(and(eq(mailSuggestions.id, id), eq(mailSuggestions.status, "proposee")));
  if (!row) throw new Error("Suggestion introuvable ou déjà traitée.");
  return row;
}

async function mark(id: string, status: "importee" | "ignoree") {
  const db = await getDb();
  // La pièce jointe n'est plus utile une fois traitée : seul le suivi (anti-doublon) est gardé.
  await db
    .update(mailSuggestions)
    .set({ status, fileData: new Uint8Array() })
    .where(eq(mailSuggestions.id, id));
}

// Import validé : vers la campagne (CV) ou vers la relecture du Sas (autre document).
export async function acceptSuggestion(id: string, userId: string) {
  exigerGmail();
  const s = await pending(id);
  const bytes = new Uint8Array(s.fileData);
  if (s.campaignId) {
    const r = await ingestCv({
      campaignId: s.campaignId,
      fileName: s.fileName,
      bytes,
      source: "Gmail",
      actorId: userId,
      sourceRef: s.sourceRef,
    });
    if (!r.ok) throw new Error(r.message);
    await mark(id, "importee");
    return {
      kind: "campagne" as const,
      message: "CV importé : il attend sa relecture dans RH › Réception des CV.",
    };
  }
  const preview = await receiveDocument(s.fileName, bytes);
  await mark(id, "importee");
  return {
    kind: "sas" as const,
    pendingId: preview.id,
    message: "Document ouvert dans le Sas pour la relecture.",
  };
}

export async function ignoreSuggestion(id: string) {
  await pending(id);
  await mark(id, "ignoree");
}
