import { createServerFn } from "@tanstack/react-start";
import { listMailboxLabels, syncGmail, testGmailConnection } from "@/server/gmail";
import { getPublicSettings } from "@/server/settings";
import { requireAdmin, requireUser } from "./auth";

export const testGmail = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .handler(() => testGmailConnection());

// Import à la demande : ouvert aux recruteurs (bouton de l'écran « Réception des CV »).
export const syncGmailNow = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(({ context }) => syncGmail(context.user.id));

// Liste à jour des libellés de la boîte, pour le formulaire d'une campagne.
export const listGmailLabels = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(() => listMailboxLabels());

// État de la boîte pour l'écran « Réception des CV » et le choix du libellé d'une campagne.
export const getGmailStatus = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => {
    const g = (await getPublicSettings()).gmail;
    return {
      configured: !!g.address && g.appPassword.set,
      connected: !!g.lastTest?.ok,
      address: g.address,
      frequency: g.frequency,
      labels: g.labels,
      lastSync: g.lastSync,
    };
  });
