import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { MAX_FILE_MB } from "@/lib/candidate-types";
import { KINDS } from "@/lib/pseudonymize";
import { DOC_TYPES } from "@/lib/sas";
import {
  addStoredToCampaign,
  askAi,
  campaignBrief,
  forgetDocument,
  labelValues,
  listAnswers,
  listStoredDocuments,
  moveStoredDocument,
  previewDocument,
  receiveDocument,
  restoreAnswer,
  saveAnswer,
  storeDocument,
  storedForAi,
  trashStoredDocument,
  validateDocument,
} from "@/server/sas";
import { requireUser } from "./auth";

const choicesSchema = z.object({
  id: z.string().uuid(),
  keep: z.array(z.string().trim().min(1).max(200)).max(200),
  manual: z
    .array(z.object({ kind: z.enum(KINDS), value: z.string().trim().min(2).max(200) }))
    .max(200),
  docType: z.enum(Object.keys(DOC_TYPES) as [keyof typeof DOC_TYPES, ...(keyof typeof DOC_TYPES)[]]).optional(),
});

export const sasReceive = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Dépôt invalide.");
    return data;
  })
  .handler(async ({ data }) => {
    const file = data.get("file");
    if (!(file instanceof File)) throw new Error("Aucun fichier reçu.");
    if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`Fichier trop lourd (${MAX_FILE_MB} Mo maximum).`);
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

export const sasAsk = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      labeledText: z.string().min(1).max(400_000),
      request: z.string().trim().min(3, "Écrivez votre demande.").max(4_000),
      documentId: z.string().uuid().optional(),
    }),
  )
  .handler(({ data, context }) => askAi(data.labeledText, data.request, data.documentId, context.user.id));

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
  .handler(({ data, context }) => addStoredToCampaign(data.documentId, data.campaignId, context.user.id));

export const sasMoveStored = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid(), docType: choicesSchema.shape.docType.unwrap() }))
  .handler(async ({ data }) => {
    await moveStoredDocument(data.id, data.docType);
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
    if (data.documentId) await saveAnswer(data.documentId, data.request ?? "", data.text, context.user.id);
    return restoreAnswer(data.text);
  });

export const sasAnswers = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ documentId: z.string().uuid() }))
  .handler(({ data }) => listAnswers(data.documentId));
