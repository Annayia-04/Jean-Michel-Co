import { createServerFn } from "@tanstack/react-start";
import { listMailboxLabels, syncGmail, testGmailConnection } from "@/server/gmail";
import { getPublicSettings } from "@/server/settings";
import { GMAIL_ACTIF, MESSAGE_GMAIL_COUPE } from "@/lib/fonctions-coupees";
import { requireAdmin, requireUser } from "./auth";

// Gmail coupé côté serveur (lot L4, B9) : chaque fonction refuse, quel que soit l'écran appelant.
function gmailCoupe() {
  if (!GMAIL_ACTIF) throw new Error(MESSAGE_GMAIL_COUPE);
}

export const testGmail = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .handler(() => {
    gmailCoupe();
    return testGmailConnection();
  });

// Import à la demande : ouvert aux recruteurs (bouton de l'écran « Réception des CV »).
export const syncGmailNow = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(({ context }) => {
    gmailCoupe();
    return syncGmail(context.user.id);
  });

// Liste à jour des libellés de la boîte, pour le formulaire d'une campagne.
export const listGmailLabels = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(() => {
    gmailCoupe();
    return listMailboxLabels();
  });

// État de la boîte pour l'écran « Réception des CV » et le choix du libellé d'une campagne.
export const getGmailStatus = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => {
    const g = (await getPublicSettings()).gmail;
    return {
      configured: GMAIL_ACTIF && !!g.address && g.appPassword.set,
      connected: !!g.lastTest?.ok,
      address: g.address,
      frequency: g.frequency,
      labels: g.labels,
      lastSync: g.lastSync,
    };
  });
