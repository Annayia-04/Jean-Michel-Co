import { timingSafeEqual } from "node:crypto";

// Garde de l'application de bureau (lot L6 de l'audit, E2 et E3).
//
// Sur le poste, il n'y a pas de mot de passe (session du poste) : sans ce garde, tout programme
// local, ou une page web par rebinding DNS, pouvait appeler le serveur en administrateur. Deux
// vérifications, sur toutes les requêtes (pages, fonctions serveur, routes /api/*) :
// 1. l'en-tête Host doit désigner la boucle locale et le port du serveur (contre le rebinding) ;
// 2. la requête doit porter le cookie du poste, égal au jeton tiré au hasard par la coque Tauri à
//    chaque lancement. La fenêtre l'obtient une fois par /__jm/entree?jeton=… ; le cookie est
//    HttpOnly et SameSite=Strict : une autre page web ne peut ni le lire ni le faire envoyer.
// Hors application de bureau (JM_BUREAU absent), rien ne change : Better Auth protège.

export const ENTREE_POSTE = "/__jm/entree";
const COOKIE = "jm_poste";

function egal(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function lireCookie(entete: string | null, nom: string) {
  for (const morceau of (entete ?? "").split(";")) {
    const [cle, ...valeur] = morceau.trim().split("=");
    if (cle === nom) return valeur.join("=");
  }
  return null;
}

function refus(status: number, message: string) {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

// Renvoie une réponse de refus (ou la redirection d'entrée), ou null si la requête peut passer.
export function verifierRequetePoste(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): Response | null {
  if (env["JM_BUREAU"] !== "1") return null;

  const jeton = env["JM_JETON_POSTE"] ?? "";
  if (jeton.length < 32) {
    return refus(503, "Jeton du poste absent : fermez puis rouvrez Jean-Michel.");
  }

  const port = env["PORT"] ?? "";
  const hote = request.headers.get("host") ?? "";
  if (!port || (hote !== `127.0.0.1:${port}` && hote !== `localhost:${port}`)) {
    return refus(403, "Adresse refusée.");
  }

  const url = new URL(request.url);
  if (url.pathname === ENTREE_POSTE) {
    if (!egal(url.searchParams.get("jeton") ?? "", jeton)) return refus(401, "Jeton invalide.");
    return new Response(null, {
      status: 303,
      headers: {
        location: "/",
        "set-cookie": `${COOKIE}=${jeton}; HttpOnly; SameSite=Strict; Path=/`,
        "cache-control": "no-store",
      },
    });
  }

  const cookie = lireCookie(request.headers.get("cookie"), COOKIE);
  if (!cookie || !egal(cookie, jeton)) {
    return refus(401, "Accès refusé : ouvrez Jean-Michel depuis son icône.");
  }
  return null;
}
