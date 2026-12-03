import { redirect } from "@tanstack/react-router";

// Fonctions coupées pour la démo et la V1 (lot L4 de l'audit ; exigences B9 et EF-120).
// Le point P5 est encore ouvert : la proposition par défaut du document 04 (Gmail coupé côté
// serveur, espace RH masqué) est appliquée sans être une décision. Pour rétablir une fonction,
// passer son interrupteur à true dans une PR relue.

// Espace RH (campagnes, réception et relecture des CV, fiches candidats) : pages redirigées vers
// l'accueil et liens retirés. Un CV peut toujours passer par le Sas comme tout autre document.
export const ESPACE_RH_ACTIF = false;

// Boîte Gmail : ni relève automatique, ni relève à la demande, ni import de pièce jointe.
export const GMAIL_ACTIF = false;

export const MESSAGE_GMAIL_COUPE =
  "La boîte Gmail est désactivée dans cette version de Jean-Michel.";

// À placer dans `beforeLoad` d'une page de l'espace RH.
export function redirigerSiRhCoupe() {
  if (!ESPACE_RH_ACTIF) throw redirect({ to: "/" });
}
