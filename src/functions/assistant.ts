import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  addNote,
  decideProposal,
  deleteConversation,
  deleteNote,
  getConversation,
  listConversations,
  listNotes,
  prepareRequest,
  runAssistant,
  setFeedback,
} from "@/server/assistant";
import { getTask } from "@/server/assistant-tasks";
import { personneEtSession } from "@/server/auth";
import { requireUser } from "./auth";

// Assistant intégré : trois temps, chacun déclenché par la personne.
// 1. préparer : la demande est pseudonymisée et renvoyée pour être relue ;
// 2. lancer : la demande validée (gardée telle quelle sur le serveur) part vers l'IA ;
// 3. décider : chaque action proposée est validée ou refusée, une par une.
// Plus la mémoire : conversations gardées, carnet de notes, retours sur les réponses.

export const assistantPrepare = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      text: z
        .string()
        .trim()
        .min(3, "Écrivez votre demande.")
        .max(4_000, "Demande trop longue (4 000 caractères au plus)."),
      conversationId: z.string().uuid().optional(),
      manual: z
        .array(
          z.object({
            kind: z.enum(["PERSONNE", "ENTREPRISE", "AUTRE"]),
            value: z.string().trim().min(2).max(200),
          }),
        )
        .max(50)
        .default([]),
      documentIds: z.array(z.string().uuid()).max(10, "10 documents joints au plus.").default([]),
      // Mots signalés que la personne a confirmés « pas confidentiels », un par un.
      motsVerifies: z.array(z.string().trim().min(2).max(200)).max(50).default([]),
    }),
  )
  .handler(async ({ data }) =>
    prepareRequest(
      data.text,
      await personneEtSession(),
      data.conversationId,
      data.manual,
      data.documentIds,
      data.motsVerifies,
    ),
  );

export const assistantRun = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ approvalId: z.string().uuid() }))
  .handler(async ({ data }) => {
    const debut = Date.now();
    try {
      return await runAssistant(data.approvalId, await personneEtSession());
    } catch (error) {
      // Trace pour diagnostiquer un échec : durée et cause seulement. Les messages d'erreur de
      // l'assistant ne contiennent ni nom ni texte de document (comptes, causes techniques).
      const cause = error instanceof Error ? `${error.name} : ${error.message}` : String(error);
      console.error(
        `[assistant] demande en échec après ${Math.round((Date.now() - debut) / 1000)} s · ${cause.slice(0, 300)}`,
      );
      throw error;
    }
  });

export const assistantDecide = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid(), accept: z.boolean() }))
  .handler(({ data, context }) => decideProposal(data.id, data.accept, context.user.id));

export const assistantConversations = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(({ context }) => listConversations(context.user.id));

export const assistantConversation = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data, context }) => getConversation(data.id, context.user.id));

export const assistantDeleteConversation = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await deleteConversation(data.id, context.user.id);
    return { ok: true };
  });

export const assistantNotes = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(() => listNotes());

export const assistantAddNote = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      text: z.string().trim().min(5, "Note trop courte.").max(500, "500 caractères au plus."),
    }),
  )
  .handler(async ({ data, context }) => {
    await addNote(data.text, context.user.id);
    return { ok: true };
  });

export const assistantDeleteNote = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await deleteNote(data.id, context.user.id);
    return { ok: true };
  });

export const assistantFeedback = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      messageId: z.string().uuid(),
      value: z.enum(["utile", "pas_utile"]),
      note: z.string().trim().max(500, "500 caractères au plus.").default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    await setFeedback(data.messageId, data.value, data.note, context.user.id);
    return { ok: true };
  });

// Avancement d'une tâche longue (tri de CV) : relu toutes les deux secondes par la page.
export const assistantTask = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data, context }) => getTask(data.id, context.user.id));
