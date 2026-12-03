import type { Kind } from "./pseudonymize";

// Éléments communs au Sas (page et serveur) : types de documents, demandes prêtes à l'emploi,
// message à coller dans Claude. Aucune donnée personnelle ici.

export const DOC_TYPES = {
  cv: "CV",
  contrat_travail: "Contrat de travail",
  avenant: "Avenant",
  devis: "Devis",
  facture: "Facture",
  assurance: "Contrat d'assurance",
  appel_offres: "Appel d'offres",
  nda: "Accord de confidentialité",
  autre: "Autre document",
} as const;
export type DocType = keyof typeof DOC_TYPES;

// Nom des dossiers de l'explorateur « Documents » (un dossier par type détecté).
export const FOLDER_LABELS: Record<DocType, string> = {
  cv: "CV",
  contrat_travail: "Contrats de travail",
  avenant: "Avenants",
  devis: "Devis",
  facture: "Factures",
  assurance: "Contrats d'assurance",
  appel_offres: "Appels d'offres",
  nda: "Accords de confidentialité",
  autre: "Autres documents",
};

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

// Un endroit du document où le jeton apparaît : de quoi juger sur pièce, sans visionneuse de pages.
export type SasOccurrence = {
  start: number;
  end: number;
  // Extrait du texte d'origine autour du jeton (lignes aplaties, sans mise en forme).
  excerpt: string;
  // Le jeton tel qu'il est écrit dans le document, surligné dans l'extrait.
  token: string;
};

export type SasGroup = {
  label: string;
  kind: Kind;
  originals: string[];
  count: number;
  occurrences: SasOccurrence[];
};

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
  // Document du même nom déjà présent dans « Documents » (avertissement, pas un blocage).
  duplicate: { count: number; lastAt: string } | null;
};

// Formats acceptés par le Sas : ceux des CV, plus les photos (lues par OCR).
export const SAS_ACCEPT =
  ".pdf,.docx,.doc,.odt,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
export const SAS_FORMATS_LABEL = "PDF (y compris scanné), Word, LibreOffice ou photo (JPEG, PNG)";

// Détection du type de document par score : chaque indice rapporte des points selon l'endroit où il
// apparaît (nom du fichier, début du document, reste du texte). Le type le mieux noté l'emporte,
// à condition d'atteindre un minimum ; sinon « Autre document ». L'utilisatrice peut toujours corriger.
type Signal = [RegExp, number];
const SIGNALS: Record<Exclude<DocType, "autre">, Signal[]> = {
  cv: [
    [/\bcv\b|curriculum/, 3],
    [/candidature/, 2],
    // Titres de rubriques seuls sur leur ligne, typiques d'un CV.
    [/^\s*(?:experiences?(?: professionnelles?)?|parcours(?: professionnel)?)\s*$/m, 3],
    [/^\s*formations?\s*$/m, 2],
    [/^\s*(?:competences|informatique|outils|atouts|langues(?: et outils)?)\s*$/m, 2],
    [/centres? d.interets?|loisirs/, 2],
    [/\b(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}\b/, 1],
    [/permis b\b/, 1],
  ],
  contrat_travail: [
    [/contrat de travail/, 4],
    [/duree (?:in)?determinee/, 3],
    [/\bcdi\b|\bcdd\b/, 2],
    [/periode d.essai/, 2],
    [/\bla salariee?\b|\ble salarie\b/, 2],
    [/convention collective/, 1],
    [/\bremuneration\b/, 1],
  ],
  avenant: [
    [/\bavenant\b/, 5],
    [/autres clauses .{0,40}inchangees|modifie (?:comme suit|l.article)/, 2],
  ],
  devis: [
    // « Devis n° … » désigne un devis ; le mot seul apparaît aussi dans un CV (« devis et facturation »).
    [/devis\s*n[°o]|n[°o] de devis/, 4],
    [/\bdevis\b/, 2],
    [/bon pour accord/, 2],
    [/validite\s*:?\s*\d+\s*jours/, 2],
    [/\bacompte\b/, 1],
    [/\bdesignation\b/, 1],
    [/total ht/, 1],
  ],
  facture: [
    [/\bfacture\b/, 4],
    [/net a payer|montant a payer|reste a payer/, 3],
    [/date d.echeance|a regler avant/, 2],
    [/penalites de retard|indemnite forfaitaire/, 2],
    [/total ttc/, 1],
  ],
  assurance: [
    [/\bdecennale\b/, 3],
    [/conditions (?:particulieres|generales)/, 2],
    [/\bassur(?:ance|e|eur)s?\b/, 2],
    [/\bsinistres?\b/, 2],
    [/\bfranchises?\b/, 2],
    [/\borias\b/, 2],
    [/\bgaranties?\b/, 1],
    [/\bprime annuelle|\bcotisation\b/, 1],
  ],
  appel_offres: [
    [/appel d.offres?/, 4],
    [/cahier des (?:charges|clauses)/, 3],
    [/reglement de (?:la )?consultation|\bdce\b/, 3],
    [/date limite de (?:remise|reception)|remise des offres/, 3],
    [/criteres? d.attribution|pouvoir adjudicateur|marche public/, 2],
  ],
  nda: [
    [/accord de (?:confidentialite|non.divulgation)|engagement de confidentialite|\bnda\b/, 5],
    [/partie (?:divulgatrice|receptrice|reveleuse)/, 3],
    [/informations confidentielles/, 2],
  ],
};

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’`]/g, "'").toLowerCase();

export function scoreDocTypes(fileName: string, text: string) {
  const name = fold(fileName.replace(/[_-]+/g, " "));
  const head = fold(text.slice(0, 1000));
  const all = fold(text);
  return (Object.keys(SIGNALS) as (keyof typeof SIGNALS)[])
    .map((type) => ({
      type,
      score: SIGNALS[type].reduce(
        (sum, [re, w]) =>
          sum + (re.test(name) ? 3 * w : 0) + (re.test(head) ? 2 * w : 0) + (re.test(all) ? w : 0),
        0,
      ),
    }))
    .sort((a, b) => b.score - a.score);
}

const MIN_SCORE = 8;

export function guessDocType(fileName: string, text: string): DocType {
  const best = scoreDocTypes(fileName, text)[0];
  return best && best.score >= MIN_SCORE ? best.type : "autre";
}

// Phrase sous les zones de dépôt et sur l'accueil : vraie quel que soit le fournisseur choisi.
// Avec une IA externe, on ne promet plus que « rien ne part » (lot L5 de l'audit, E6).
export function promesseDepot(iaLocale: boolean) {
  return iaLocale
    ? "Vos documents sont pseudonymisés sur cet ordinateur et lus par l'IA installée ici : ils ne partent pas sur Internet."
    : "Vos documents sont pseudonymisés sur cet ordinateur. Seul le texte étiqueté, que vous relisez et validez, part vers le service d'IA choisi dans les Réglages.";
}

export const PROMPTS = [
  {
    id: "resume",
    label: "Résumer le document",
    types: [
      "contrat_travail",
      "avenant",
      "devis",
      "facture",
      "assurance",
      "appel_offres",
      "nda",
      "autre",
    ],
    text: "Résume ce document en 10 lignes maximum : objet, parties, engagements principaux, montants et dates clés.",
  },
  {
    id: "vigilance",
    label: "Points de vigilance pour Signarama",
    types: [
      "contrat_travail",
      "avenant",
      "devis",
      "facture",
      "assurance",
      "appel_offres",
      "nda",
      "autre",
    ],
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
  {
    id: "facture",
    label: "Vérifier cette facture",
    types: ["facture"],
    text: "Vérifie cette facture : cohérence des quantités, prix et totaux (HT, TVA, TTC), mentions obligatoires présentes ou manquantes, échéance et pénalités. Signale toute anomalie et ce qu'il faut demander au fournisseur.",
  },
  {
    id: "assurance",
    label: "Analyser ce contrat d'assurance",
    types: ["assurance"],
    text: "Analyse ce contrat d'assurance pour Signarama Montpellier, agence de signalétique (fabrication et pose d'enseignes) : activités garanties, exclusions, plafonds, franchises, prime, obligations de déclaration et risques de non-couverture pour notre activité réelle (travaux en hauteur, raccordement électrique, totems). Termine par les questions à poser à l'assureur.",
  },
  {
    id: "nda",
    label: "Analyser cet accord de confidentialité",
    types: ["nda"],
    text: "Analyse cet accord de confidentialité du point de vue de Signarama Montpellier : informations couvertes, durée, obligations, exceptions, sanctions et clauses déséquilibrées. Indique ce que nous pouvons faire ou non avec ces informations, notamment les confier à un outil d'IA.",
  },
  { id: "libre", label: "Demande libre", types: Object.keys(DOC_TYPES), text: "" },
] as const satisfies readonly {
  id: string;
  label: string;
  types: readonly string[];
  text: string;
}[];

// Demande d'évaluation d'un CV au regard d'une campagne de l'espace RH.
export function cvRequestFor(brief: string) {
  return `Évalue ce CV au regard du poste suivant, pour Signarama Montpellier :\n${brief}\n\nDonne : points forts, points à vérifier en entretien, critères remplis ou non, et une note sur 10. Ne tiens compte ni de l'âge, ni du sexe, ni de l'origine, ni de la situation familiale, ni du lieu de résidence.`;
}

export const LABEL_RULE =
  "Important : ce document a été pseudonymisé. Les étiquettes entre crochets ([PERSONNE_1], [ENTREPRISE_2], [SIRET_1]…) remplacent des données confidentielles. Reprends-les exactement telles quelles dans ta réponse, sans les modifier ni chercher à deviner ce qu'elles cachent.";

export function buildClaudeMessage(request: string, labeledText: string) {
  return `${request.trim()}\n\n${LABEL_RULE}\n\n--- DOCUMENT ---\n${labeledText}\n--- FIN DU DOCUMENT ---`;
}
