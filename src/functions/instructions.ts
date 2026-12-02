import { createServerFn } from "@tanstack/react-start";
import { MAX_AUDIO_MB, proposeInstructionSchema } from "@/lib/instruction-schema";
import { proposeChanges, transcribeAudio } from "@/server/instructions";
import { requireUser } from "./auth";

// Consigne de tri d'une campagne, dictée ou tapée : transcription puis propositions de réglages.
// L'application, après validation par la recruteuse, est dans campaigns.ts (applyInstructionChanges).

export const transcribeInstruction = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Envoi invalide.");
    return data;
  })
  .handler(async ({ data }) => {
    const campaignId = String(data.get("campaignId") ?? "");
    const audio = data.get("audio");
    if (!campaignId) throw new Error("Campagne introuvable.");
    if (!(audio instanceof File) || audio.size < 1024)
      throw new Error("Enregistrement vide ou trop court.");
    if (audio.size > MAX_AUDIO_MB * 1024 * 1024) {
      throw new Error(`Enregistrement trop lourd (${MAX_AUDIO_MB} Mo maximum).`);
    }
    return { text: await transcribeAudio(audio, campaignId) };
  });

// Dictée de l'assistant : même chaîne que la consigne vocale, sans campagne rattachée.
export const dicterDemande = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Envoi invalide.");
    return data;
  })
  .handler(async ({ data }) => {
    const audio = data.get("audio");
    if (!(audio instanceof File) || audio.size < 1024)
      throw new Error("Enregistrement vide ou trop court.");
    if (audio.size > MAX_AUDIO_MB * 1024 * 1024) {
      throw new Error(`Enregistrement trop lourd (${MAX_AUDIO_MB} Mo maximum).`);
    }
    return { text: await transcribeAudio(audio) };
  });

export const proposeInstructionChanges = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(proposeInstructionSchema)
  .handler(({ data }) => proposeChanges(data.campaignId, data.text));
