// Le compte du poste, partagé par le serveur et l'interface.
//
// En application de bureau, la session est celle de la machine Windows (voir
// `server/session-poste.ts`) : il n'y a pas de mot de passe, donc pas de déconnexion possible.
// L'adresse sert de repère aux deux côtés — d'où ce module neutre, importable par le client.
export const COURRIEL_DU_POSTE = "poste@jean-michel.local";
