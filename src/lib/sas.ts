import type { Kind } from "./pseudonymize";

// Éléments communs au Sas (page et serveur) : types de documents, demandes prêtes à l'emploi,
// message à coller dans Claude. Aucune donnée personnelle ici.

export const DOC_TYPES = {
  cv: "CV",
  contrat_travail: "Contrat de travail",
  avenant: "Avenant",
  devis: "Devis",
  appel_offres: "Appel d'offres",
  autre: "Autre document",
} as const;
export type DocType = keyof typeof DOC_TYPES;

export const KIND_LABELS: Record<Kind, string> = {
  PERSONNE: "Personnes",
  ENTREPRISE: "Entreprises",
  ADRESSE: "Adresses",
  EMAIL: "E-mails",
  TELEPHONE: "Téléphones",
  LIEN: "Liens",
  SIRET: "SIRET",
  SIREN: "SIREN",
  TVA: "TVA intracommunautaire",
  IBAN: "IBAN",
  SECU: "N° de sécurité sociale",
  DATE_NAISSANCE: "Dates de naissance",
  LIEU_NAISSANCE: "Lieux de naissance",
  NATIONALITE: "Nationalités",
  SITUATION_FAMILIALE: "Situations familiales",
  AGE: "Âges",
  IMMATRICULATION: "Immatriculations",
  REFERENCE: "Références (contrat, police…)",
  INITIALES: "Initiales",
  AUTRE: "Autres termes",
};

// Ordre d'affichage dans la relecture : ce qui identifie le plus en premier.
export const KIND_ORDER: Kind[] = [
  "PERSONNE",
  "ENTREPRISE",
  "INITIALES",
  "ADRESSE",
  "EMAIL",
  "TELEPHONE",
  "LIEN",
  "SIRET",
  "SIREN",
  "TVA",
  "IBAN",
  "SECU",
  "IMMATRICULATION",
  "REFERENCE",
  "DATE_NAISSANCE",
  "LIEU_NAISSANCE",
  "AGE",
  "NATIONALITE",
  "SITUATION_FAMILIALE",
  "AUTRE",
];

// Ajout manuel dans la relecture : trois choix suffisent.
export const MANUAL_KINDS = [
  { kind: "PERSONNE", label: "Personne" },
  { kind: "ENTREPRISE", label: "Entreprise" },
  { kind: "AUTRE", label: "Autre" },
] as const satisfies readonly { kind: Kind; label: string }[];

export type SasGroup = { label: string; kind: Kind; originals: string[]; count: number };

export type SasPreview = {
  id: string;
  fileName: string;
  docType: DocType;
  author: string;
  labeledText: string;
  groups: SasGroup[];
  suspects: string[];
  leaks: string[];
  // Texte lu par reconnaissance de caractères (scan, photo) : relecture plus attentive.
  ocr: boolean;
  truncated: boolean;
};

// Formats acceptés par le Sas : ceux des CV, plus les photos (lues par OCR).
export const SAS_ACCEPT = ".pdf,.docx,.doc,.odt,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
export const SAS_FORMATS_LABEL = "PDF (y compris scanné), Word, LibreOffice ou photo (JPEG, PNG)";

export function guessDocType(fileName: string, text: string): DocType {
  const s = `${fileName} ${text.slice(0, 600)}`.toLowerCase();
  if (/avenant/.test(s)) return "avenant";
  if (/contrat de travail|\bcdi\b|\bcdd\b/.test(s)) return "contrat_travail";
  if (/devis/.test(s)) return "devis";
  if (/appel d.offres|cahier des charges|consultation/.test(s)) return "appel_offres";
  if (/\bcv\b|curriculum|candidature|expérience/.test(s)) return "cv";
  return "autre";
}

export const PROMPTS = [
  {
    id: "resume",
    label: "Résumer le document",
    types: ["contrat_travail", "avenant", "devis", "appel_offres", "autre"],
    text: "Résume ce document en 10 lignes maximum : objet, parties, engagements principaux, montants et dates clés.",
  },
  {
    id: "vigilance",
    label: "Points de vigilance pour Signarama",
    types: ["contrat_travail", "avenant", "devis", "appel_offres", "autre"],
    text: "Tu conseilles Signarama Montpellier, agence de signalétique (enseignes, pose, vitrophanie). Liste les points de vigilance de ce document pour Signarama : clauses risquées ou illégales, obligations, délais, pénalités, éléments manquants. Classe-les du plus important au moins important et propose une formulation corrigée quand c'est utile.",
  },
  {
    id: "avenant_cdi",
    label: "Rédiger un avenant de passage en CDI",
    types: ["contrat_travail"],
    text: "À partir de ce contrat de travail, rédige un avenant de passage en contrat à durée indéterminée pour la même personne. Reprends les étiquettes existantes pour l'employeur et la salariée. Pour chaque information nouvelle (date d'effet, nouvelle rémunération…), écris {{À COMPLÉTER : description}}. Termine par la liste des points à faire vérifier par un juriste.",
  },
  {
    id: "dupliquer_contrat",
    label: "Préparer un contrat pour un nouveau salarié",
    types: ["contrat_travail"],
    text: "Transforme ce contrat de travail en modèle réutilisable pour un nouveau salarié : garde les étiquettes de l'employeur, remplace chaque information propre à l'ancien salarié par {{À COMPLÉTER : description}}, et signale les clauses à revoir (notamment celles qui posent un problème juridique).",
  },
  {
    id: "comparer_cv",
    label: "Évaluer le CV au regard de l'offre",
    types: ["cv"],
    text: "Voici l'offre : Assistant(e) commercial(e) et administratif(ve) chez Signarama Montpellier (accueil, devis, facturation, relances, commandes fournisseurs, planning de pose ; Bac+2 type BTS GPME, NDRC ou SAM ; expérience en ADV, agence de communication, imprimerie ou enseigniste appréciée ; Pack Office). Évalue ce CV au regard de l'offre : points forts, points à vérifier en entretien, note sur 10. Ne tiens compte ni de l'âge, ni du sexe, ni de l'origine, ni de la situation familiale, ni du lieu de résidence.",
  },
  {
    id: "devis",
    label: "Analyser ce devis",
    types: ["devis"],
    text: "Analyse ce devis : prestations incluses et exclues, cohérence des prix, conditions de paiement et de délai, points à négocier ou à clarifier avant signature.",
  },
  {
    id: "appel_offres",
    label: "Analyser cet appel d'offres",
    types: ["appel_offres"],
    text: "Analyse cet appel d'offres pour Signarama Montpellier : besoin exprimé, critères de sélection, exigences techniques et administratives, délais, risques, et liste des pièces à fournir. Indique si l'affaire semble intéressante pour une agence de signalétique de taille humaine.",
  },
  { id: "libre", label: "Demande libre", types: Object.keys(DOC_TYPES), text: "" },
] as const satisfies readonly { id: string; label: string; types: readonly string[]; text: string }[];

export const LABEL_RULE =
  "Important : ce document a été pseudonymisé. Les étiquettes entre crochets ([PERSONNE_1], [ENTREPRISE_2], [SIRET_1]…) remplacent des données confidentielles. Reprends-les exactement telles quelles dans ta réponse, sans les modifier ni chercher à deviner ce qu'elles cachent.";

export function buildClaudeMessage(request: string, labeledText: string) {
  return `${request.trim()}\n\n${LABEL_RULE}\n\n--- DOCUMENT ---\n${labeledText}\n--- FIN DU DOCUMENT ---`;
}
