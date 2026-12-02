// Mode nuit de la maquette : la pièce s'assombrit de 18 h à 6 h, et l'enseigne s'allume.
//
// L'attribut est posé sur <html> depuis le client, jamais par un script en ligne (la CSP
// `script-src 'self'` le bloque) ni pendant le rendu serveur (le serveur ne connaît pas l'heure
// de la personne et l'écart avec l'hydratation ferait clignoter la page).

const JOUR_DEBUT = 6;
const NUIT_DEBUT = 18;

export function themeSelonLHeure(maintenant = new Date()): "dark" | "light" {
  const heure = maintenant.getHours();
  return heure >= NUIT_DEBUT || heure < JOUR_DEBUT ? "dark" : "light";
}

export function appliquerThemeNuit() {
  const racine = document.documentElement;
  const poser = () => {
    racine.dataset["theme"] = themeSelonLHeure();
  };
  poser();
  // Repasse la frontière 18 h / 6 h même si l'onglet reste ouvert toute la journée.
  const minuterie = window.setInterval(poser, 15 * 60 * 1000);
  return () => window.clearInterval(minuterie);
}
