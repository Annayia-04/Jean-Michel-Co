import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { MAX_FILE_MB } from "@/lib/candidate-types";
import { KINDS } from "@/lib/pseudonymize";
import { DOC_TYPES } from "@/lib/sas";
import {
  addStoredToCampaign,
  askAi,
  campaignBrief,
  copyForClaude,
  forgetDocument,
  labelValues,
  listAnswers,
  listStoredDocuments,
  moveStoredDocument,
  prepareAsk,
  previewDocument,
  receiveDocument,
  restoreAnswer,
  saveAnswer,
  storeDocument,
  storedForAi,
  trashStoredDocument,
  listTrashedDocuments,
  restoreStoredDocument,
  deleteStoredDocumentForever,
  validateDocument,
} from "@/server/sas";
import { SortieBloquee } from "@/server/controle-sortie";
import { personneEtSession } from "@/server/auth";
import { requireUser } from "./auth";
import { docxBlob } from "@/lib/word-export";

const choicesSchema = z.object({
  id: z.string().uuid(),
  keep: z.array(z.string().trim().min(1).max(200)).max(200),
  manual: z
    .array(z.object({ kind: z.enum(KINDS), value: z.string().trim().min(2).max(200) }))
    .max(200),
  docType: z
    .enum(Object.keys(DOC_TYPES) as [keyof typeof DOC_TYPES, ...(keyof typeof DOC_TYPES)[]])
    .optional(),
  dismissed: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
});

// Mots signalés dans la demande et confirmés « non confidentiels » par la personne.
const motsVerifiesSchema = z.array(z.string().trim().min(1).max(200)).max(100).default([]);

// Envoi refusé par le contrôle commun : résultat lisible par la page (qui propose de confirmer
// les mots à vérifier) plutôt qu'une erreur. Les autres erreurs passent telles quelles.
async function siBloque<T>(envoi: () => Promise<T>) {
  try {
    return { statut: "ok" as const, ...(await envoi()) };
  } catch (error) {
    if (error instanceof SortieBloquee) {
      return {
        statut: "bloque" as const,
        message: error.message,
        motsAVerifier: error.motsAVerifier,
      };
    }
    throw error;
  }
}

export const sasReceive = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Dépôt invalide.");
    return data;
  })
  .handler(async ({ data }) => {
    const file = data.get("file");
    if (!(file instanceof File)) throw new Error("Aucun fichier reçu.");
    if (file.size > MAX_FILE_MB * 1024 * 1024)
      throw new Error(`Fichier trop lourd (${MAX_FILE_MB} Mo maximum).`);
    return receiveDocument(file.name, new Uint8Array(await file.arrayBuffer()));
  });

export const sasPreview = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(choicesSchema)
  .handler(({ data }) => previewDocument(data.id, data));

export const sasValidate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(choicesSchema)
  .handler(({ data, context }) => validateDocument(data.id, data, context.user.id));

export const sasForget = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data }) => {
    forgetDocument(data.id);
    return { ok: true };
  });

// Envoi à l'IA en deux temps (lot L2) : le navigateur ne transmet jamais le texte, seulement
// l'identifiant du document validé et la demande ; l'envoi lui-même ne prend qu'un jeton
// d'approbation, à usage unique, lié au texte, à la demande et à la destination.
export const sasPrepareAsk = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      documentId: z.string().uuid(),
      request: z.string().trim().min(3, "Écrivez votre demande.").max(4_000),
      motsVerifies: motsVerifiesSchema,
    }),
  )
  .handler(async ({ data }) => {
    const qui = await personneEtSession();
    return siBloque(() => prepareAsk(data.documentId, data.request, data.motsVerifies, qui));
  });

export const sasAsk = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ approvalId: z.string().uuid() }))
  .handler(async ({ data }) => {
    const qui = await personneEtSession();
    return siBloque(() => askAi(data.approvalId, qui));
  });

// Copier-coller vers son propre Claude : texte relu sur le serveur, même contrôle que l'envoi direct.
export const sasCopy = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      documentId: z.string().uuid(),
      request: z.string().trim().min(3, "Écrivez votre demande avant de copier.").max(4_000),
      motsVerifies: motsVerifiesSchema,
    }),
  )
  .handler(({ data }) =>
    siBloque(() => copyForClaude(data.documentId, data.request, data.motsVerifies)),
  );

export const sasStore = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(choicesSchema)
  .handler(({ data, context }) => storeDocument(data.id, data, context.user.id));

export const sasListStored = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(() => listStoredDocuments());

export const sasStoredForAi = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data }) => storedForAi(data.id));

export const sasCampaignBrief = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ campaignId: z.string().min(1).max(200) }))
  .handler(({ data }) => campaignBrief(data.campaignId));

export const sasAddToCampaign = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: z.string().uuid(), campaignId: z.string().min(1).max(200) }))
  .handler(({ data, context }) =>
    addStoredToCampaign(data.documentId, data.campaignId, context.user.id),
  );

export const sasMoveStored = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid(), docType: choicesSchema.shape.docType.unwrap() }))
  .handler(async ({ data }) => {
    await moveStoredDocument(data.id, data.docType);
    return { ok: true };
  });

export const sasListTrash = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(() => listTrashedDocuments());

export const sasRestoreStored = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    await restoreStoredDocument(data.id);
    return { ok: true };
  });

export const sasDeleteForever = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    await deleteStoredDocumentForever(data.id);
    return { ok: true };
  });

export const sasTrashStored = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    await trashStoredDocument(data.id);
    return { ok: true };
  });

export const sasLabelValues = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ text: z.string().min(1).max(200_000) }))
  .handler(({ data }) => labelValues(data.text));

export const sasRestore = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      text: z.string().min(1, "Collez la réponse de l'IA.").max(200_000),
      documentId: z.string().uuid().optional(),
      request: z.string().max(4_000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    // Réponse collée depuis Claude : conservée avec le document, comme une réponse directe.
    if (data.documentId)
      await saveAnswer(data.documentId, data.request ?? "", data.text, context.user.id);
    return restoreAnswer(data.text);
  });

export const sasAnswers = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: z.string().uuid() }))
  .handler(({ data }) => listAnswers(data.documentId));

// Écran 11 — le brouillon. On ne stocke rien de plus : le texte saisi est mis en forme dans un
// .docx, puis passe par le même guichet que n'importe quel document déposé (lecture, repérage,
// étiquetage). Un brouillon se vérifie donc exactement comme un contrat reçu, et rien n'est
// conservé avant la validation.
const brouillonSchema = z.object({
  titre: z.string().trim().min(3, "Le titre est trop court.").max(200),
  categorie: z.string().trim().max(60),
  dateEffet: z.string().trim().max(20),
  montant: z.string().trim().max(40),
  corps: z.string().trim().min(20, "Le corps du document est trop court.").max(20000),
});

function nomDeFichier(titre: string) {
  const base = titre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${base || "brouillon"}.docx`;
}

export const sasBrouillon = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(brouillonSchema)
  .handler(async ({ data }) => {
    const entete = [
      data.categorie ? `Catégorie : ${data.categorie}` : null,
      data.dateEffet ? `Date d'effet : ${data.dateEffet}` : null,
      data.montant ? `Montant : ${data.montant}` : null,
    ].filter(Boolean);
    const texte = [
      `# ${data.titre}`,
      ...(entete.length ? ["", ...entete] : []),
      "",
      data.corps,
    ].join(String.fromCharCode(10));

    const docx = await docxBlob(texte, { title: data.titre, organisation: "" });
    const octets = new Uint8Array(await docx.arrayBuffer());
    return receiveDocument(nomDeFichier(data.titre), octets);
  });
