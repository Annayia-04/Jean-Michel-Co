import {
  exigerRh,
  MESSAGE_TRANSCRIPTION_COUPEE,
  TRANSCRIPTION_EN_LIGNE_ACTIVE,
} from "@/lib/fonctions-coupees";
import { createServerFn } from "@tanstack/react-start";
import { MAX_AUDIO_MB, proposeInstructionSchema } from "@/lib/instruction-schema";
import { transcrireLocalement } from "@/server/dictee-locale";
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
    exigerRh();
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
    // Local : l'audio ne sort pas du poste. La transcription en ligne n'est possible que si elle
    // est activée (P2 : coupée dans le profil confidentiel), et jamais en repli silencieux.
    const moteur = String(data.get("moteur") ?? "local");
    if (moteur !== "local") {
      if (!TRANSCRIPTION_EN_LIGNE_ACTIVE || moteur !== "openai") {
        throw new Error(MESSAGE_TRANSCRIPTION_COUPEE);
      }
      return { text: await transcribeAudio(audio), moteur };
    }
    const wav = new Uint8Array(await audio.arrayBuffer());
    return { text: await transcrireLocalement(wav), moteur: "local" };
  });

export const proposeInstructionChanges = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(proposeInstructionSchema)
  .handler(({ data }) => proposeChanges(data.campaignId, data.text));
