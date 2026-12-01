import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { backupEmailSchema, confirmBackupEmailSchema } from "@/lib/user-schema";
import { checkPassword } from "@/server/auth";
import {
  clearBackupEmail,
  confirmBackupEmailChange,
  startBackupEmailChange,
} from "@/server/backup-email";
import { getDb } from "@/server/db/client";
import { logEvent } from "@/server/events";
import { requireSession } from "./auth";

// « Mon compte » : adresse e-mail de secours de la double authentification. Ces fonctions restent
// permises avant d'avoir configuré la double authentification obligatoire.

async function assertPassword(userId: string, password: string) {
  if (!(await checkPassword(userId, password))) throw new Error("Mot de passe incorrect.");
}

// Envoie un code de confirmation à la nouvelle adresse (mot de passe actuel demandé).
export const sendBackupEmailCode = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .validator(backupEmailSchema)
  .handler(async ({ data, context }) => {
    await assertPassword(context.user.id, data.password);
    await startBackupEmailChange(context.user.id, data.email);
  });

export const confirmBackupEmail = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .validator(confirmBackupEmailSchema)
  .handler(async ({ data, context }) => {
    await confirmBackupEmailChange(context.user.id, data.code);
    // Le journal ne garde pas l'adresse, seulement le nom du compte.
    await logEvent(await getDb(), {
      type: "email_secours_modifie",
      actorId: context.user.id,
      details: { name: context.user.name, action: "enregistrée" },
    });
  });

export const removeBackupEmail = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .validator(z.object({ password: z.string().min(1, "Indiquez votre mot de passe actuel.") }))
  .handler(async ({ data, context }) => {
    await assertPassword(context.user.id, data.password);
    await clearBackupEmail(context.user.id);
    await logEvent(await getDb(), {
      type: "email_secours_modifie",
      actorId: context.user.id,
      details: { name: context.user.name, action: "retirée" },
    });
  });
