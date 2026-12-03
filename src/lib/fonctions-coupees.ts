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

export const MESSAGE_RH_COUPE =
  "L'espace RH est désactivé dans cette version de Jean-Michel. Un CV peut passer par le Sas comme tout autre document.";

// P10 (directive du 3 décembre) : pas de nouveau tri de CV en lot pendant la démonstration. La
// fonction et les tris déjà faits restent (consultation, tableau Excel) ; seul le lancement est
// refusé, au niveau du service (assistant-tasks.ts), quel que soit le chemin d'appel.
export const TRI_CV_ACTIF = false;
export const MESSAGE_TRI_COUPE =
  "Le tri de CV en lot est désactivé dans cette version de démonstration. Les tris déjà faits restent consultables.";

// P2 : profil confidentiel. La dictée se fait sur le poste (Whisper local) ; la transcription par
// un service en ligne (OpenAI) est refusée côté serveur, sans repli.
export const TRANSCRIPTION_EN_LIGNE_ACTIVE = false;
export const MESSAGE_TRANSCRIPTION_COUPEE =
  "La transcription en ligne est désactivée : la dictée se fait uniquement sur cet ordinateur.";

// Refus au niveau du service (pas seulement de l'écran) : à appeler en tête des fonctions.
export function exigerGmail() {
  if (!GMAIL_ACTIF) throw new Error(MESSAGE_GMAIL_COUPE);
}
export function exigerRh() {
  if (!ESPACE_RH_ACTIF) throw new Error(MESSAGE_RH_COUPE);
}
export function exigerTri() {
  if (!TRI_CV_ACTIF) throw new Error(MESSAGE_TRI_COUPE);
}

// À placer dans `beforeLoad` d'une page de l'espace RH.
export function redirigerSiRhCoupe() {
  if (!ESPACE_RH_ACTIF) throw redirect({ to: "/" });
}
