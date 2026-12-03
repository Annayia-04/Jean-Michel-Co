// Mode nuit de la maquette : la pièce s'assombrit de 18 h à 6 h, et l'enseigne s'allume.
//
// L'attribut est posé sur <html> depuis le client, jamais par un script en ligne (la CSP
// `script-src 'self'` le bloque) ni pendant le rendu serveur (le serveur ne connaît pas l'heure
// de la personne et l'écart avec l'hydratation ferait clignoter la page).
//
// La personne peut forcer un registre dans les Réglages : « automatique » suit l'heure,
// « clair » et « sombre » la contredisent. Le choix est gardé dans ce navigateur.

const JOUR_DEBUT = 6;
const NUIT_DEBUT = 18;

export const CLE_THEME = "jm-theme";

export type PreferenceTheme = "auto" | "clair" | "sombre";
export type Theme = "dark" | "light";

export function themeSelonLHeure(maintenant = new Date()): Theme {
  const heure = maintenant.getHours();
  return heure >= NUIT_DEBUT || heure < JOUR_DEBUT ? "dark" : "light";
}

/** La préférence enregistrée, ou « automatique » si rien n'a été choisi. */
export function lirePreference(): PreferenceTheme {
  if (typeof window === "undefined") return "auto";
  try {
    const brut = window.localStorage.getItem(CLE_THEME);
    return brut === "clair" || brut === "sombre" ? brut : "auto";
  } catch {
    // Navigation privée ou stockage refusé : on retombe sur l'automatique, jamais sur une erreur.
    return "auto";
  }
}

function themeDeLaPreference(preference: PreferenceTheme): Theme {
  if (preference === "clair") return "light";
  if (preference === "sombre") return "dark";
  return themeSelonLHeure();
}

/** Pose le registre sur <html> selon la préférence courante. */
export function appliquerTheme() {
  document.documentElement.dataset["theme"] = themeDeLaPreference(lirePreference());
}

/** Enregistre la préférence et l'applique tout de suite, sans rechargement. */
export function enregistrerPreference(preference: PreferenceTheme) {
  try {
    if (preference === "auto") window.localStorage.removeItem(CLE_THEME);
    else window.localStorage.setItem(CLE_THEME, preference);
  } catch {
    // Sans stockage, le choix ne survivra pas au rechargement — mais l'écran reste cohérent.
  }
  appliquerTheme();
}

export function appliquerThemeNuit() {
  appliquerTheme();
  // Repasse la frontière 18 h / 6 h même si l'onglet reste ouvert toute la journée ; inutile
  // quand un registre est forcé, mais la vérification ne coûte rien.
  const minuterie = window.setInterval(
    () => {
      if (lirePreference() === "auto") appliquerTheme();
    },
    15 * 60 * 1000,
  );
  return () => window.clearInterval(minuterie);
}
