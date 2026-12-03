import type { Kind } from "./pseudonymize";

// Modèles de contrat (partagé page et serveur). Un modèle est un texte où :
// - {{Nom du champ}} est une donnée à remplir à chaque nouveau contrat (ancien salarié retiré) ;
// - [ENTREPRISE_1], [SIRET_1]… sont les données fixes de l'employeur, remises à la génération.

export const FIELD = /\{\{\s*([^}]+?)\s*\}\}/g;

export function fieldsOf(body: string) {
  return [...new Set([...body.matchAll(FIELD)].map((m) => (m[1] ?? "").trim()))].filter(Boolean);
}

export function fillTemplate(
  body: string,
  values: Record<string, string>,
  blank = "________________",
) {
  return body.replace(FIELD, (_m, name: string) => values[name.trim()]?.trim() || blank);
}

// Données qui changent d'un salarié à l'autre : proposées comme champs par défaut.
export const VARIABLE_KINDS = new Set<Kind>([
  "PERSONNE",
  "ADRESSE",
  "EMAIL",
  "TELEPHONE",
  "DATE_NAISSANCE",
  "LIEU_NAISSANCE",
  "NATIONALITE",
  "SITUATION_FAMILIALE",
  "AGE",
  "SECU",
  "IBAN",
  "IMMATRICULATION",
  "INITIALES",
]);

export const DEFAULT_FIELD_NAMES: Partial<Record<Kind, string>> = {
  PERSONNE: "Nom et prénom du salarié",
  ADRESSE: "Adresse du salarié",
  EMAIL: "E-mail du salarié",
  TELEPHONE: "Téléphone",
  DATE_NAISSANCE: "Date de naissance",
  LIEU_NAISSANCE: "Lieu de naissance",
  NATIONALITE: "Nationalité",
  SITUATION_FAMILIALE: "Situation familiale",
  AGE: "Âge",
  SECU: "N° de sécurité sociale",
  IBAN: "IBAN du salarié",
  IMMATRICULATION: "Immatriculation du véhicule",
  INITIALES: "Initiales",
  ENTREPRISE: "Entreprise",
  SIRET: "SIRET",
  SIREN: "SIREN",
  TVA: "TVA intracommunautaire",
  REFERENCE: "Référence",
  LIEN: "Lien",
  AUTRE: "Information",
};
