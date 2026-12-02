// Suivi du parcours des candidats et journal d'activité (partagés navigateur / serveur).

export const candidateStages = [
  "a_traiter",
  "contacte",
  "entretien",
  "retenu",
  "refuse",
  "embauche",
] as const;
export type CandidateStage = (typeof candidateStages)[number];

export const stageLabels: Record<CandidateStage, string> = {
  a_traiter: "À traiter",
  contacte: "Contacté",
  entretien: "Entretien",
  retenu: "Retenu",
  refuse: "Refusé",
  embauche: "Embauché",
};

export const eventTypes = [
  // Candidat (supprimés avec le CV au bout de 24 mois)
  "cv_recu",
  "cv_analyse",
  "analyse_echec",
  "etape",
  "commentaire",
  "note_entretien",
  "identite_consultee",
  "cv_ouvert",
  "masquage_corrige",
  "cv_corbeille",
  "cv_restaure",
  // Journal (sans donnée personnelle de candidat : codes uniquement)
  "cv_supprime",
  "campagne_creee",
  "campagne_modifiee",
  "campagne_supprimee",
  "campagne_corbeille",
  "campagne_restauree",
  "criteres_modifies",
  "ponderation_modifiee",
  "shortlist_modifiee",
  "utilisateur_cree",
  "utilisateur_supprime",
  "mot_de_passe_reinitialise",
  "role_modifie",
  "double_auth_reinitialisee",
  "email_secours_modifie",
  "parametres_modifies",
  "import_gmail",
  "demo_reinitialisee",
  // Assistant (compteurs et types d'action seulement, jamais un texte ni un nom)
  "assistant_demande",
  "assistant_action",
] as const;
export type EventType = (typeof eventTypes)[number];

export type EventDetails = Record<string, string | number | boolean | null>;

export const NOTE_MAX_LENGTH = 2000;

function str(details: EventDetails, key: string) {
  const v = details[key];
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

// Réglage modifié à partir d'une consigne dictée ou tapée (fenêtre « Consigne vocale »).
function viaInstruction(details: EventDetails) {
  return details["source"] === "consigne" ? " (consigne)" : "";
}

function stage(details: EventDetails, key: string) {
  const v = details[key];
  return typeof v === "string" && v in stageLabels ? stageLabels[v as CandidateStage] : "—";
}

// Phrase affichée dans l'historique et dans les exports.
export function describeEvent(type: EventType, details: EventDetails): string {
  const code = str(details, "code");
  const campaign = str(details, "campaignTitle");
  switch (type) {
    case "cv_recu":
      return `CV reçu (${str(details, "source").replace("dépôt PDF", "import de fichier") || "import de fichier"})`;
    case "cv_analyse":
      return `${details["reanalyse"] ? "CV réanalysé" : "CV analysé"} : ${str(details, "score")}/100${details["eliminated"] ? ", critère éliminatoire non rempli" : ""}`;
    case "analyse_echec":
      return "Échec de l'analyse";
    case "etape":
      return `Étape : ${stage(details, "from")} → ${stage(details, "to")}`;
    case "commentaire":
      return "Commentaire";
    case "note_entretien":
      return "Note d'entretien";
    case "identite_consultee":
      return "Identité consultée";
    case "cv_ouvert":
      return "CV d'origine ouvert";
    case "masquage_corrige": {
      const n = Number(details["count"]) || 0;
      return n === 0
        ? "Masquage corrigé : tous les éléments sont de nouveau masqués"
        : `Masquage corrigé : ${n} élément${n > 1 ? "s" : ""} masqué${n > 1 ? "s" : ""} à tort, transmis en clair`;
    }
    case "cv_supprime":
      return `CV ${code} supprimé définitivement`;
    case "cv_corbeille":
      return `CV ${code} mis à la corbeille`;
    case "cv_restaure":
      return `CV ${code} restauré depuis la corbeille`;
    case "campagne_creee":
      return `Campagne créée : ${campaign}`;
    case "campagne_modifiee":
      return `Campagne modifiée : ${campaign}`;
    case "campagne_supprimee":
      return `Campagne supprimée définitivement : ${campaign}`;
    case "campagne_corbeille": {
      const n = Number(details["count"]) || 0;
      return `Campagne mise à la corbeille : ${campaign}${n ? ` (avec ${n} CV)` : ""}`;
    }
    case "campagne_restauree":
      return `Campagne restaurée depuis la corbeille : ${campaign}`;
    case "criteres_modifies":
      return `Critère « ${str(details, "label")} » : ${str(details, "action")}${viaInstruction(details)}`;
    case "ponderation_modifiee":
      // Résumé des axes depuis le 07/10 ; les anciens événements gardent les 3 axes d'origine.
      return str(details, "summary")
        ? `Pondération : ${str(details, "summary")}${viaInstruction(details)}`
        : `Pondération : expérience ${str(details, "experience")} %, relation client ${str(details, "equipe")} %, diplômes ${str(details, "diplomes")} %${viaInstruction(details)}`;
    case "shortlist_modifiee":
      return `Profils à faire ressortir : ${str(details, "size")}${viaInstruction(details)}`;
    case "utilisateur_cree":
      return `Compte créé : ${str(details, "name")}`;
    case "utilisateur_supprime":
      return `Compte supprimé : ${str(details, "name")}`;
    case "mot_de_passe_reinitialise":
      return `Nouveau mot de passe défini pour ${str(details, "name")}`;
    case "role_modifie":
      return `Rôle de ${str(details, "name")} : ${str(details, "role") === "admin" ? "administrateur" : "recruteur"}`;
    case "double_auth_reinitialisee":
      return `Double authentification réinitialisée pour ${str(details, "name")}`;
    case "email_secours_modifie":
      return `Adresse e-mail de secours ${str(details, "action")} pour ${str(details, "name")}`;
    case "parametres_modifies":
      return `Paramètres modifiés : ${str(details, "section")}`;
    case "import_gmail":
      return `Import Gmail : ${str(details, "imported")} CV importé(s), ${str(details, "skipped")} ignoré(s)${Number(details["errors"]) > 0 ? `, ${str(details, "errors")} erreur(s)` : ""}`;
    case "demo_reinitialisee":
      return "Données de démonstration réinitialisées";
    case "assistant_demande":
      return `Demande à l'assistant : ${str(details, "etapes")} étape(s), ${str(details, "propositions")} proposition(s)`;
    case "assistant_action": {
      const action = str(details, "action");
      const statut = str(details, "statut");
      if (action === "retour") {
        return `Retour sur une réponse de l'assistant : ${statut === "utile" ? "utile" : "pas utile"}`;
      }
      if (action === "carnet") {
        return `Carnet de l'assistant : note ${statut === "effacee" ? "effacée" : "ajoutée"}`;
      }
      return `Proposition de l'assistant (${action}) ${statut === "validee" ? "validée" : "refusée"}`;
    }
  }
}

// Événements dont le texte libre (commentaire, note) est affiché sous la phrase.
export function eventText(details: EventDetails) {
  return str(details, "text");
}

export const eventGroups = {
  candidats: [
    "cv_recu",
    "cv_analyse",
    "analyse_echec",
    "etape",
    "commentaire",
    "note_entretien",
    "identite_consultee",
    "cv_ouvert",
    "masquage_corrige",
    "cv_corbeille",
    "cv_restaure",
    "cv_supprime",
  ],
  campagnes: [
    "campagne_creee",
    "campagne_modifiee",
    "campagne_supprimee",
    "campagne_corbeille",
    "campagne_restauree",
    "criteres_modifies",
    "ponderation_modifiee",
    "shortlist_modifiee",
  ],
  comptes: [
    "utilisateur_cree",
    "utilisateur_supprime",
    "mot_de_passe_reinitialise",
    "role_modifie",
    "double_auth_reinitialisee",
    "email_secours_modifie",
  ],
  parametres: ["parametres_modifies", "import_gmail", "demo_reinitialisee"],
  assistant: ["assistant_demande", "assistant_action"],
} satisfies Record<string, EventType[]>;
