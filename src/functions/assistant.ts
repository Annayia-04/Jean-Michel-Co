import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { decideProposal, prepareRequest, runAssistant } from "@/server/assistant";
import { requireUser } from "./auth";

// Assistant intégré : trois temps, chacun déclenché par la personne.
// 1. préparer : la demande est pseudonymisée et renvoyée pour être relue ;
// 2. lancer : la demande validée (gardée telle quelle sur le serveur) part vers l'IA ;
// 3. décider : chaque action proposée est validée ou refusée, une par une.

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
    }),
  )
  .handler(({ data, context }) =>
    prepareRequest(data.text, context.user.id, data.conversationId, data.manual),
  );

export const assistantRun = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ approvalId: z.string().uuid() }))
  .handler(({ data, context }) => runAssistant(data.approvalId, context.user.id));

export const assistantDecide = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid(), accept: z.boolean() }))
  .handler(({ data, context }) => decideProposal(data.id, data.accept, context.user.id));
