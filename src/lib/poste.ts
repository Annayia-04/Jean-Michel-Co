// Le compte du poste, partagé par le serveur et l'interface.
//
// En application de bureau, la session est celle de la machine Windows (voir
// `server/session-poste.ts`) : il n'y a pas de mot de passe, donc pas de déconnexion possible.
// L'adresse sert de repère aux deux côtés — d'où ce module neutre, importable par le client.
export const COURRIEL_DU_POSTE = "poste@jean-michel.local";

/**
 * Mode de session d'un poste.
 *
 * - absent (défaut) : **la session du poste**, celle du compte Windows — les collègues entrent
 *   sans mot de passe, ce qui était le but de l'application de bureau ;
 * - `compte` : session Better Auth classique, avec mot de passe. C'est le mode démonstration :
 *   on se déconnecte vraiment et on entre sous l'identité d'un autre compte.
 *
 * Le choix est un cookie de session, remis à « poste » à la demande depuis l'écran de connexion —
 * sinon une démonstration mal terminée laisserait le poste sans accès.
 */
export const COOKIE_MODE_SESSION = "jm-session-mode";

export type ModeSession = "poste" | "compte";
