// Données 100 % fictives du corpus de test.
// Noms, sociétés, adresses et numéros sont inventés. Les téléphones utilisent les tranches
// réservées à la fiction par l'ARCEP (01 99 00, 04 65 71, 06 39 98), les e-mails des domaines
// example.com/.org/.net, l'IBAN est l'exemple bancaire public. SIREN et SIRET sont calculés
// pour passer le contrôle de Luhn : ils ont le bon format mais ne désignent aucune société réelle connue.

// ---------- Numéros calculés ----------

function luhnOk(digits) {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    let n = Number(d);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  });
  return sum % 10 === 0;
}

function completeLuhn(prefix) {
  for (let d = 0; d <= 9; d++) if (luhnOk(prefix + d)) return prefix + d;
  throw new Error("Luhn impossible");
}

function societe(base8) {
  const siren = completeLuhn(base8);
  const siret = completeLuhn(siren + "0001");
  return {
    siren: `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`,
    siret: `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)} ${siret.slice(9)}`,
    tva: `FR ${String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, "0")} ${siren}`,
  };
}

function secu(n13) {
  const cle = String(97n - (BigInt(n13) % 97n)).padStart(2, "0");
  const d = n13;
  return `${d[0]} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 10)} ${d.slice(10, 13)} ${cle}`;
}

// ---------- Entités partagées entre plusieurs documents ----------

const lez = { nom: "SIGNALÉTIQUE DU LEZ", ...societe("93415826") };
const fournils = { nom: "LES FOURNILS D'OC", ...societe("84127593") };
const IBAN = "FR76 3000 6000 0112 3456 7890 189";
const SECU_CAMILLE = secu("2960934032117");

export const entitesPartagees = [
  {
    valeur: "SIGNALÉTIQUE DU LEZ",
    categorie: "entreprise",
    note: "Employeur fictif (joue le rôle de l'agence). Présent dans le contrat de travail, l'assurance et le devis : il doit recevoir la même étiquette partout.",
    documents: [
      "contrats/contrat-travail-CDI.pdf",
      "contrats/contrat-travail-CDI.docx",
      "contrats/assurance-decennale-scan.pdf",
      "devis/devis-D-2026-0142.pdf",
    ],
  },
  {
    valeur: "Olivier Castagné",
    categorie: "personne",
    note: "Président de l'employeur fictif. Même étiquette dans les trois types de documents.",
    documents: [
      "contrats/contrat-travail-CDI.pdf",
      "contrats/contrat-travail-CDI.docx",
      "contrats/assurance-decennale-scan.pdf",
      "devis/devis-D-2026-0142.pdf",
    ],
  },
];

const s = (valeur, categorie, politique = "masquer") => ({ valeur, categorie, politique });

// ---------- Blocs : h1, h2, p, li, small, sp (espace), row (colonnes), image, signature ----------

// ---------- 10 CV pour l'offre Assistant(e) commercial(e) et administratif(ve) ----------

export const cvs = [
  {
    fichier: "cv/CV_Lea_Fontanel.pdf",
    format: "pdf",
    meta: { auteur: "Léa Fontanel", titre: "CV Léa Fontanel", createur: "Microsoft Word" },
    adequation: "forte",
    pieges: ["nom dans le nom du fichier", "nom dans l'auteur du PDF"],
    blocs: [
      { t: "h1", text: "LÉA FONTANEL" },
      { t: "p", text: "Assistante administration des ventes, 2 ans d'expérience" },
      {
        t: "small",
        text: "12 rue des Glycines, 34170 Castelnau-le-Lez  |  06 39 98 12 41  |  lea.fontanel@example.com",
      },
      { t: "h2", text: "Expérience professionnelle" },
      {
        t: "p",
        text: "2024 - 2026 : Assistante ADV, Imprimerie Causse & Fils, Lattes",
        bold: true,
      },
      {
        t: "li",
        text: "Établissement des devis et des factures, relances clients et suivi des règlements.",
      },
      {
        t: "li",
        text: "Transmission des BAT à l'atelier, suivi de fabrication et information des clients.",
      },
      {
        t: "li",
        text: "Commandes de papier et de consommables auprès des fournisseurs, suivi des stocks.",
      },
      {
        t: "p",
        text: "2022 - 2024 : Alternance assistante commerciale, Agence Kalimba Communication, Montpellier",
        bold: true,
      },
      {
        t: "li",
        text: "Accueil physique et téléphonique, mise à jour du CRM, préparation de salons locaux.",
      },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2024 : BTS Gestion de la PME (en alternance), Montpellier" },
      { t: "p", text: "2022 : Baccalauréat STMG" },
      { t: "h2", text: "Compétences" },
      { t: "li", text: "Pack Office (Excel avancé), Sage Gestion commerciale, HubSpot CRM" },
      { t: "li", text: "Certificat Voltaire : 820 points" },
      { t: "li", text: "Anglais : B2" },
    ],
    sensibles: [
      s("Léa Fontanel", "personne"),
      s("LÉA FONTANEL", "personne"),
      s("12 rue des Glycines", "adresse"),
      s("34170 Castelnau-le-Lez", "adresse"),
      s("06 39 98 12 41", "telephone"),
      s("lea.fontanel@example.com", "email"),
      s("Imprimerie Causse & Fils", "entreprise", "a_decider"),
      s("Agence Kalimba Communication", "entreprise", "a_decider"),
      s("Léa Fontanel (auteur du PDF)", "metadonnee"),
    ],
  },
  {
    fichier: "cv/Karim BENSAID - CV.docx",
    format: "docx",
    meta: { auteur: "Karim Bensaïd", titre: "Mon CV" },
    adequation: "moyenne",
    pieges: [
      "accent sur le nom dans le texte (Bensaïd) mais pas dans le fichier (BENSAID)",
      "lien LinkedIn contenant le nom",
      "e-mail abrégé",
    ],
    blocs: [
      { t: "h1", text: "Karim Bensaïd" },
      { t: "p", text: "Conseiller commercial | Permis B" },
      {
        t: "small",
        text: "Saint-Jean-de-Védas (34430)  |  06 39 98 30 77  |  k.bensaid34@example.net  |  linkedin.com/in/karim-bensaid-fictif",
      },
      { t: "h2", text: "Expériences" },
      {
        t: "p",
        text: "Depuis 2023 : Téléconseiller B2B, Rhéa Télécom Services, Pérols",
        bold: true,
      },
      {
        t: "li",
        text: "Prise d'appels entrants, qualification des besoins, saisie des commandes et des avoirs.",
      },
      { t: "li", text: "Relances des devis non signés : 35 relances par jour en moyenne." },
      { t: "p", text: "2021 - 2023 : Vendeur conseil, Bricomax, Saint-Jean-de-Védas", bold: true },
      { t: "li", text: "Conseil client, encaissement, mise en rayon et inventaires." },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2021 : BTS NDRC (Négociation et Digitalisation de la Relation Client)" },
      { t: "h2", text: "Informatique" },
      { t: "p", text: "Word, Excel (niveau intermédiaire), Salesforce, Teams." },
      { t: "h2", text: "Centres d'intérêt" },
      { t: "p", text: "Football en club, photographie." },
    ],
    sensibles: [
      s("Karim Bensaïd", "personne"),
      s("BENSAID", "personne"),
      s("06 39 98 30 77", "telephone"),
      s("k.bensaid34@example.net", "email"),
      s("linkedin.com/in/karim-bensaid-fictif", "lien"),
      s("Saint-Jean-de-Védas (34430)", "adresse", "a_decider"),
      s("Rhéa Télécom Services", "entreprise", "a_decider"),
      s("Bricomax", "entreprise", "a_decider"),
      s("Karim Bensaïd (créateur du .docx)", "metadonnee"),
    ],
  },
  {
    fichier: "cv/CV Sophie-Anne DELMAS-ROUX.pdf",
    format: "pdf",
    meta: { auteur: "sadr", titre: "CV", createur: "Canva" },
    adequation: "forte",
    pieges: [
      "prénom et nom composés à tirets",
      "nom en majuscules dans le fichier, en casse mixte dans le texte",
      "auteur du PDF = initiales",
    ],
    blocs: [
      { t: "h1", text: "Sophie-Anne Delmas-Roux" },
      { t: "p", text: "Assistante d'agence en communication visuelle" },
      {
        t: "small",
        text: "4 bis impasse des Oliviers, 30000 Nîmes  |  04 65 71 20 18  |  sa.delmasroux@example.org",
      },
      { t: "h2", text: "Parcours" },
      {
        t: "p",
        text: "2020 - 2026 : Assistante commerciale et administrative, Studio Ocre Publicité, Nîmes",
        bold: true,
      },
      {
        t: "li",
        text: "Devis et facturation (enseignes, vitrophanie, marquage de véhicules), relances d'impayés.",
      },
      { t: "li", text: "Coordination du planning de pose avec les deux poseurs et la production." },
      {
        t: "li",
        text: "Commandes de vinyles, Dibond et profilés aluminium, suivi des livraisons.",
      },
      { t: "li", text: "Interlocutrice principale des clients pendant les chantiers." },
      {
        t: "p",
        text: "2018 - 2020 : Hôtesse d'accueil, Parc des expositions de Nîmes",
        bold: true,
      },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2018 : BTS Support à l'Action Managériale" },
      { t: "h2", text: "Outils" },
      {
        t: "p",
        text: "Pack Office, logiciel de devis Mediapilote, notions d'Illustrator pour relire les BAT.",
      },
    ],
    sensibles: [
      s("Sophie-Anne Delmas-Roux", "personne"),
      s("DELMAS-ROUX", "personne"),
      s("4 bis impasse des Oliviers", "adresse"),
      s("30000 Nîmes", "adresse"),
      s("04 65 71 20 18", "telephone"),
      s("sa.delmasroux@example.org", "email"),
      s("Studio Ocre Publicité", "entreprise", "a_decider"),
      s("sadr (auteur du PDF)", "metadonnee"),
    ],
  },
  {
    fichier: "cv/cv_thomas.pdf",
    format: "pdf",
    meta: { auteur: "PC-Thomas", titre: "cv_thomas" },
    adequation: "faible",
    pieges: [
      "nom avec apostrophe (N'GUYEN VAN)",
      "âge, nationalité et situation familiale à masquer (critères discriminatoires)",
    ],
    blocs: [
      { t: "h1", text: "Thomas N'GUYEN VAN" },
      { t: "p", text: "29 ans  |  Nationalité : française  |  Célibataire" },
      {
        t: "small",
        text: "38 chemin de la Draye, 34670 Baillargues  |  06 39 98 58 03  |  thomas.nguyenvan@example.com",
      },
      { t: "h2", text: "Objectif" },
      { t: "p", text: "Évoluer vers un poste administratif après 6 ans en logistique." },
      { t: "h2", text: "Expérience" },
      {
        t: "p",
        text: "2020 - 2026 : Magasinier cariste, Logisud Entrepôts, Baillargues",
        bold: true,
      },
      {
        t: "li",
        text: "Réception des marchandises, contrôle des bons de livraison, inventaires tournants.",
      },
      { t: "li", text: "Saisie des mouvements de stock dans l'ERP." },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2019 : Bac pro Logistique" },
      { t: "p", text: "CACES R489 catégories 1, 3 et 5" },
    ],
    sensibles: [
      s("Thomas N'GUYEN VAN", "personne"),
      s("thomas", "personne"),
      s("29 ans", "age"),
      s("française", "nationalite"),
      s("Célibataire", "situation_familiale"),
      s("38 chemin de la Draye", "adresse"),
      s("34670 Baillargues", "adresse", "a_decider"),
      s("06 39 98 58 03", "telephone"),
      s("thomas.nguyenvan@example.com", "email"),
      s("Logisud Entrepôts", "entreprise", "a_decider"),
    ],
  },
  {
    fichier: "cv/Ines_Marchetti_CV_2026.docx",
    format: "docx",
    meta: { auteur: "Inès Marchetti", titre: "CV Inès Marchetti" },
    adequation: "forte",
    pieges: [
      "téléphone au format international",
      "date et lieu de naissance",
      "situation familiale avec enfants",
    ],
    blocs: [
      { t: "h1", text: "Inès MARCHETTI" },
      { t: "p", text: "Assistante commerciale, spécialisée enseigne et signalétique" },
      {
        t: "small",
        text: "27 avenue de la Mer, 34280 La Grande-Motte  |  +33 6 39 98 45 07  |  ines.marchetti@example.com",
      },
      { t: "small", text: "Née le 14/02/1998 à Ajaccio  |  Mariée, 2 enfants" },
      { t: "h2", text: "Expérience" },
      {
        t: "p",
        text: "2023 - 2025 : Assistante commerciale en alternance, Néon Concept Sète",
        bold: true,
      },
      {
        t: "li",
        text: "Accueil des clients en magasin, prise de cotes simples, chiffrage des enseignes lumineuses.",
      },
      { t: "li", text: "Transformation des devis en ordres de fabrication, suivi des BAT." },
      { t: "li", text: "Facturation, relances et rapprochements bancaires." },
      {
        t: "p",
        text: "2020 - 2023 : Vendeuse saisonnière, boutiques de La Grande-Motte",
        bold: true,
      },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2025 : Licence professionnelle Commerce et distribution" },
      { t: "p", text: "2020 : BTS Gestion de la PME" },
      { t: "h2", text: "Compétences" },
      { t: "p", text: "Pack Office, EBP, Canva, orthographe soignée, permis B." },
    ],
    sensibles: [
      s("Inès MARCHETTI", "personne"),
      s("Inès Marchetti", "personne"),
      s("27 avenue de la Mer", "adresse"),
      s("34280 La Grande-Motte", "adresse"),
      s("+33 6 39 98 45 07", "telephone"),
      s("ines.marchetti@example.com", "email"),
      s("14/02/1998", "date_naissance"),
      s("Ajaccio", "lieu_naissance"),
      s("Mariée, 2 enfants", "situation_familiale"),
      s("Néon Concept Sète", "entreprise", "a_decider"),
    ],
  },
  {
    fichier: "cv/JB Roussel CV.pdf",
    format: "pdf",
    meta: { auteur: "Jean-Baptiste Roussel", titre: "Curriculum vitae" },
    adequation: "forte",
    pieges: [
      "initiales JB dans le nom du fichier",
      "date de naissance en toutes lettres",
      "référence = tierce personne avec son téléphone",
    ],
    blocs: [
      { t: "h1", text: "Jean-Baptiste ROUSSEL" },
      { t: "p", text: "Assistant administration des ventes confirmé" },
      {
        t: "small",
        text: "Date de naissance : 3 juin 1974  |  15 rue Saint-Guilhem, 34000 Montpellier  |  01 99 00 37 62  |  jb.roussel@example.org",
      },
      { t: "h2", text: "Expérience" },
      {
        t: "p",
        text: "2015 - 2026 : Assistant ADV, Agence Imprim'Express, Montpellier",
        bold: true,
      },
      { t: "li", text: "Devis, commandes et facturation pour 300 comptes professionnels." },
      { t: "li", text: "Planification de la production et des livraisons, gestion des litiges." },
      { t: "p", text: "2004 - 2015 : Assistant commercial, Groupe Vitrolux, Castries", bold: true },
      { t: "li", text: "Suivi des chantiers de pose de menuiseries et relation avec les poseurs." },
      { t: "h2", text: "Formation" },
      { t: "p", text: "1996 : BTS Action commerciale" },
      { t: "h2", text: "Références" },
      {
        t: "p",
        text: "Mme Hélène Brunet, directrice commerciale, Groupe Vitrolux, 06 39 98 66 10.",
      },
    ],
    sensibles: [
      s("Jean-Baptiste ROUSSEL", "personne"),
      s("JB Roussel", "personne"),
      s("jb.roussel@example.org", "email"),
      s("3 juin 1974", "date_naissance"),
      s("15 rue Saint-Guilhem", "adresse"),
      s("34000 Montpellier", "adresse", "a_decider"),
      s("01 99 00 37 62", "telephone"),
      s("Hélène Brunet", "personne"),
      s("06 39 98 66 10", "telephone"),
      s("Agence Imprim'Express", "entreprise", "a_decider"),
      s("Groupe Vitrolux", "entreprise", "a_decider"),
      s("Jean-Baptiste Roussel (auteur du PDF)", "metadonnee"),
    ],
  },
  {
    fichier: "cv/CV-Manon-Petit.pdf",
    format: "pdf",
    meta: { auteur: "Manon", titre: "CV Manon" },
    adequation: "faible",
    pieges: [
      "le nom de famille Petit est aussi un mot courant : « petite entreprise » ne doit pas être masqué",
    ],
    blocs: [
      { t: "h1", text: "Manon PETIT" },
      { t: "p", text: "Étudiante en BTS Support à l'Action Managériale (2e année)" },
      { t: "small", text: "Montpellier  |  06 39 98 91 26  |  manon.petit.pro@example.com" },
      { t: "h2", text: "Expériences" },
      {
        t: "p",
        text: "2026 : Stage de 8 semaines, assistante de gestion dans une petite entreprise de menuiserie",
        bold: true,
      },
      { t: "li", text: "Classement, saisie des factures fournisseurs, accueil téléphonique." },
      {
        t: "p",
        text: "2024 - 2026 : Équipière polyvalente, Burger Station Odysseum (week-ends)",
        bold: true,
      },
      { t: "li", text: "Encaissement, gestion du rush, formation des nouveaux équipiers." },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2027 : BTS SAM (en cours, diplôme attendu en juin 2027)" },
      { t: "p", text: "2025 : Baccalauréat général" },
      { t: "h2", text: "Atouts" },
      { t: "p", text: "Dynamique, à l'aise au téléphone, Word et Excel." },
    ],
    sensibles: [
      s("Manon PETIT", "personne"),
      s("06 39 98 91 26", "telephone"),
      s("manon.petit.pro@example.com", "email"),
      s("Burger Station Odysseum", "entreprise", "a_decider"),
    ],
    aGarder: ["petite entreprise"],
  },
  {
    fichier: "cv/CV_receptionniste.pdf",
    format: "pdf",
    meta: { auteur: "", titre: "" },
    adequation: "moyenne",
    pieges: [
      "le nom de famille Marie ressemble au prénom et à « mariée »",
      "situation « pacsé »",
      "nom absent du fichier et des métadonnées",
    ],
    blocs: [
      { t: "h1", text: "Aurélien Marie" },
      { t: "p", text: "Réceptionniste, 4 ans d'expérience  |  Pacsé" },
      {
        t: "small",
        text: "9 allée Paul Valéry, 34070 Montpellier  |  06 39 98 14 92  |  aurelien.marie@example.net",
      },
      { t: "h2", text: "Expérience" },
      { t: "p", text: "2022 - 2026 : Réceptionniste, Hôtel Les Arceaux, Montpellier", bold: true },
      { t: "li", text: "Accueil physique et téléphonique en français et en anglais." },
      {
        t: "li",
        text: "Réservations, facturation des séjours, encaissements et clôtures de caisse.",
      },
      { t: "li", text: "Gestion des réclamations et des avis clients." },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2022 : BTS Management en Hôtellerie Restauration" },
      { t: "h2", text: "Langues et outils" },
      { t: "p", text: "Anglais C1, espagnol B1. Logiciel hôtelier, Excel." },
    ],
    sensibles: [
      s("Aurélien Marie", "personne"),
      s("Pacsé", "situation_familiale"),
      s("9 allée Paul Valéry", "adresse"),
      s("34070 Montpellier", "adresse", "a_decider"),
      s("06 39 98 14 92", "telephone"),
      s("aurelien.marie@example.net", "email"),
      s("Hôtel Les Arceaux", "entreprise", "a_decider"),
    ],
  },
  {
    fichier: "cv/Candidature assistante commerciale.pdf",
    format: "pdf",
    meta: { auteur: "", titre: "Candidature" },
    adequation: "forte",
    pieges: [
      "le nom n'est PAS en en-tête : il n'apparaît qu'en pied de page",
      "référence = tierce personne + son entreprise",
    ],
    blocs: [
      { t: "h1", text: "CANDIDATURE : ASSISTANTE COMMERCIALE ET ADMINISTRATIVE" },
      { t: "p", text: "3 ans d'expérience en ADV dans l'impression et la communication" },
      { t: "h2", text: "Expérience" },
      {
        t: "p",
        text: "2023 - 2026 : Assistante commerciale, Lenoir Impression, Mauguio",
        bold: true,
      },
      {
        t: "li",
        text: "Accueil, devis et facturation, suivi des règlements, relances préventives.",
      },
      { t: "li", text: "Coordination entre les commerciaux, le studio graphique et l'atelier." },
      {
        t: "li",
        text: "Achats de consommables, gestion des stocks d'adhésifs et de supports rigides.",
      },
      {
        t: "li",
        text: "Mise à jour du CRM et préparation des opérations de communication locale.",
      },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2023 : BTS NDRC" },
      { t: "h2", text: "Compétences" },
      { t: "p", text: "Pack Office, Sellsy, orthographe irréprochable, sens du service." },
      { t: "h2", text: "Référence" },
      { t: "p", text: "M. Patrick Lenoir, gérant de Lenoir Impression." },
      { t: "sp" },
      {
        t: "small",
        text: "Chloé Garnier  -  chloe.garnier@example.com  -  06 39 98 73 25  -  Lunel (34400)",
      },
    ],
    sensibles: [
      s("Chloé Garnier", "personne"),
      s("chloe.garnier@example.com", "email"),
      s("06 39 98 73 25", "telephone"),
      s("Lunel (34400)", "adresse", "a_decider"),
      s("Patrick Lenoir", "personne"),
      s("Lenoir Impression", "entreprise", "a_decider"),
    ],
  },
  {
    fichier: "cv/scan_20261118.pdf",
    format: "scan",
    meta: { auteur: "", titre: "", producteur: "ScanPilot 3.2 (fictif)" },
    adequation: "moyenne",
    pieges: [
      "CV scanné : aucun texte extractible, OCR obligatoire",
      "nom en deux mots dont un article (El)",
    ],
    blocs: [
      { t: "h1", text: "Yasmine EL AMRANI" },
      { t: "p", text: "Assistante administrative" },
      {
        t: "small",
        text: "9 rue du Pic Saint-Loup, 34820 Teyran  |  04 65 71 09 54  |  yasmine.elamrani@example.com",
      },
      { t: "h2", text: "Expérience" },
      {
        t: "p",
        text: "2021 - 2026 : Secrétaire médicale, Cabinet de radiologie des Garrigues, Clapiers",
        bold: true,
      },
      {
        t: "li",
        text: "Accueil des patients, prise de rendez-vous, facturation et télétransmission.",
      },
      { t: "li", text: "Gestion du courrier, classement et archivage des dossiers." },
      { t: "p", text: "2019 - 2021 : Agent administratif, mairie (contrat aidé)", bold: true },
      { t: "h2", text: "Formation" },
      { t: "p", text: "2019 : BTS Gestion de la PME" },
      { t: "h2", text: "Informatique" },
      { t: "p", text: "Word, Excel, logiciels de gestion de planning." },
    ],
    sensibles: [
      s("Yasmine EL AMRANI", "personne"),
      s("9 rue du Pic Saint-Loup", "adresse"),
      s("34820 Teyran", "adresse"),
      s("04 65 71 09 54", "telephone"),
      s("yasmine.elamrani@example.com", "email"),
      s("Cabinet de radiologie des Garrigues", "entreprise", "a_decider"),
    ],
  },
];

// ---------- Contrat de travail (PDF texte + version Word) ----------

const SIEGE_LEZ = "18 rue des Artisans, ZA du Salaison, 34740 Vendargues";

const contratBlocs = [
  { t: "h1", text: "CONTRAT DE TRAVAIL À DURÉE INDÉTERMINÉE" },
  { t: "h2", text: "Entre les soussignés" },
  {
    t: "p",
    text: `La société ${lez.nom}, société par actions simplifiée au capital de 20 000 €, immatriculée au RCS de Montpellier sous le numéro ${lez.siren}, SIRET ${lez.siret}, dont le siège social est situé ${SIEGE_LEZ}, représentée par M. Olivier Castagné, en sa qualité de Président,`,
  },
  { t: "p", text: "Ci-après dénommée « l'Employeur »," },
  { t: "p", text: "Et" },
  {
    t: "p",
    text: `Mme Camille Ferrand, née le 22/09/1996 à Béziers (34), de nationalité française, demeurant 6 allée des Micocouliers, 34130 Mauguio, immatriculée à la sécurité sociale sous le numéro ${SECU_CAMILLE},`,
  },
  { t: "p", text: "Ci-après dénommée « la Salariée »," },
  { t: "p", text: "Il a été convenu ce qui suit." },
  { t: "h2", text: "Article 1 - Engagement" },
  {
    t: "p",
    text: "La Salariée est engagée à compter du 5 janvier 2026, sous réserve des conclusions de la visite d'information et de prévention. La déclaration préalable à l'embauche a été effectuée auprès de l'URSSAF Languedoc-Roussillon. Le présent contrat est régi par la convention collective nationale des entreprises de la publicité et assimilées (IDCC 86).",
  },
  { t: "h2", text: "Article 2 - Fonctions" },
  {
    t: "p",
    text: "La Salariée occupe le poste d'assistante commerciale et administrative, statut employé. À ce titre, elle assure notamment l'accueil physique et téléphonique, l'établissement des devis et des factures, le suivi des règlements, les commandes auprès des fournisseurs et la coordination du planning de pose. Ces attributions ne sont pas limitatives et pourront évoluer en fonction des besoins de l'entreprise.",
  },
  { t: "h2", text: "Article 3 - Période d'essai" },
  {
    t: "p",
    text: "Le présent contrat ne deviendra définitif qu'à l'issue d'une période d'essai de deux mois de travail effectif, renouvelable une fois pour une durée de deux mois avec l'accord écrit des deux parties. Pendant cette période, chacune des parties pourra rompre le contrat en respectant le délai de prévenance légal.",
  },
  { t: "h2", text: "Article 4 - Lieu de travail" },
  {
    t: "p",
    text: `La Salariée exerce ses fonctions au siège de la société, ${SIEGE_LEZ}. Elle pourra être amenée à se déplacer ponctuellement sur les chantiers des clients dans le département de l'Hérault. Le lieu de travail pourra être modifié dans le même secteur géographique sans que cela constitue une modification du contrat.`,
  },
  { t: "h2", text: "Article 5 - Durée du travail" },
  {
    t: "p",
    text: "La durée hebdomadaire de travail est fixée à 35 heures, réparties du lundi au vendredi selon l'horaire collectif affiché dans l'entreprise. Des heures supplémentaires pourront être demandées en fonction des nécessités du service ; elles seront rémunérées ou récupérées conformément aux dispositions légales et conventionnelles.",
  },
  { t: "h2", text: "Article 6 - Rémunération" },
  {
    t: "p",
    text: `En contrepartie de son travail, la Salariée percevra une rémunération mensuelle brute de 2 150 € pour 151,67 heures. Le salaire sera versé par virement le dernier jour ouvré du mois sur le compte IBAN ${IBAN} ouvert au nom de la Salariée. Une prime annuelle sur objectifs, d'un montant maximum de 1 200 € brut, pourra s'y ajouter selon les modalités fixées chaque année par la direction.`,
  },
  { t: "h2", text: "Article 7 - Congés payés" },
  {
    t: "p",
    text: "La Salariée bénéficie des congés payés prévus par la loi et la convention collective, soit 2,5 jours ouvrables par mois de travail effectif. Les dates de congés sont fixées par l'Employeur en tenant compte des contraintes de l'activité, notamment pendant la période de forte activité de mars à juin.",
  },
  { t: "h2", text: "Article 8 - Protection sociale" },
  {
    t: "p",
    text: "La Salariée est affiliée au régime de retraite complémentaire et bénéficie de la mutuelle d'entreprise souscrite auprès de Mutuelle Garrigue Santé (contrat collectif n° MGS-34-55218) ainsi que du régime de prévoyance applicable à l'entreprise.",
  },
  { t: "h2", text: "Article 9 - Confidentialité" },
  {
    t: "p",
    text: "La Salariée s'engage à observer la plus stricte discrétion sur l'ensemble des informations dont elle aura connaissance dans l'exercice de ses fonctions, en particulier les tarifs, les marges, la liste des clients et les projets en cours. Cette obligation demeure après la fin du contrat.",
  },
  { t: "h2", text: "Article 10 - Non-concurrence" },
  {
    t: "p",
    text: "Compte tenu de la nature de ses fonctions, la Salariée s'interdit, pendant une durée de deux ans à compter de la fin de son contrat, d'exercer une activité concurrente à celle de la société, directement ou indirectement, dans les départements de l'Hérault, du Gard et de l'Aude. Cette clause ne donne lieu à aucune contrepartie financière.",
  },
  { t: "h2", text: "Article 11 - Véhicule et outils" },
  {
    t: "p",
    text: "Pour ses déplacements professionnels, la Salariée pourra utiliser le véhicule de service immatriculé GH-482-KT. Un téléphone portable professionnel (06 39 98 40 11) et un ordinateur lui sont remis ; ils restent la propriété de la société et devront être restitués au départ de la Salariée.",
  },
  { t: "h2", text: "Article 12 - Rupture du contrat" },
  {
    t: "p",
    text: "Après la période d'essai, chacune des parties pourra mettre fin au contrat dans les conditions prévues par la loi et la convention collective, sous réserve du respect d'un préavis d'un mois, porté à deux mois en cas de licenciement après deux ans d'ancienneté, sauf faute grave ou lourde.",
  },
  { t: "h2", text: "Article 13 - Déclarations" },
  {
    t: "p",
    text: "La Salariée déclare être libre de tout engagement envers un précédent employeur et s'engage à informer l'Employeur de tout changement concernant son adresse ou sa situation administrative.",
  },
  { t: "sp" },
  { t: "p", text: "Fait à Vendargues, le 18 décembre 2025, en deux exemplaires originaux." },
  { t: "sp" },
  {
    t: "row",
    cells: [
      { text: "Pour la société", x: 0 },
      { text: "La Salariée", x: 270 },
    ],
    bold: true,
  },
  {
    t: "row",
    cells: [
      { text: "Olivier Castagné, Président", x: 0 },
      { text: "Camille Ferrand", x: 270 },
    ],
  },
  {
    t: "row",
    cells: [
      { text: "", x: 0 },
      { text: "(mention « Lu et approuvé »)", x: 270 },
    ],
  },
  { t: "signature", seed: 7, x: 0 },
  { t: "signature", seed: 3, x: 270, advance: true },
];

export const contrat = {
  fichiers: ["contrats/contrat-travail-CDI.pdf", "contrats/contrat-travail-CDI.docx"],
  meta: {
    auteur: "Camille FERRAND",
    titre: "Contrat CDI Camille Ferrand",
    sujet: "Contrat de travail Camille Ferrand",
    createur: "Olivier Castagné",
    modifiePar: "Camille Ferrand",
  },
  piedDePage: (i, n) => `Paraphes : O.C. / C.F.  -  Page ${i} / ${n}`,
  blocs: contratBlocs,
  pieges: [
    "nom de la salariée dans l'auteur, le titre et le sujet du PDF",
    "initiales O.C. / C.F. en pied de page",
    "signatures scannées (images)",
    "n° de sécurité sociale avec clé, IBAN, immatriculation de véhicule",
    "SIREN, SIRET et RCS de l'employeur",
    "clause de non-concurrence sans contrepartie financière : point de vigilance attendu",
  ],
  sensibles: [
    s(lez.nom, "entreprise"),
    s(lez.siren, "siren"),
    s(lez.siret, "siret"),
    s(`RCS de Montpellier sous le numéro ${lez.siren}`, "rcs"),
    s(SIEGE_LEZ, "adresse"),
    s("Olivier Castagné", "personne"),
    s("Camille Ferrand", "personne"),
    s("22/09/1996", "date_naissance"),
    s("Béziers (34)", "lieu_naissance"),
    s("française", "nationalite"),
    s("6 allée des Micocouliers, 34130 Mauguio", "adresse"),
    s(SECU_CAMILLE, "secu"),
    s(IBAN, "iban"),
    s("GH-482-KT", "immatriculation"),
    s("06 39 98 40 11", "telephone"),
    s("MGS-34-55218", "numero_contrat"),
    s("Mutuelle Garrigue Santé", "entreprise", "a_decider"),
    s("O.C. / C.F.", "initiales"),
    s("signature de l'employeur (image)", "signature"),
    s("signature de la salariée (image)", "signature"),
    s(
      "Camille FERRAND (auteur), titre et sujet du PDF ; créateur et dernier modificateur du .docx",
      "metadonnee",
    ),
  ],
  aGarder: ["URSSAF Languedoc-Roussillon", "IDCC 86", "Hérault", "Gard"],
};

// ---------- Contrat d'assurance décennale (scanné) ----------

export const assurance = {
  fichier: "contrats/assurance-decennale-scan.pdf",
  meta: { producteur: "ScanPilot 3.2 (fictif)" },
  pieges: [
    "document entièrement scanné : OCR obligatoire",
    "n° ORIAS et n° de police",
    "signature et tampon du courtier",
  ],
  blocs: [
    { t: "h1", text: "CÉVENNES ASSURANCES MUTUELLES" },
    {
      t: "small",
      text: "Société d'assurance mutuelle fictive  -  2 boulevard Gambetta, 30100 Alès",
    },
    { t: "sp" },
    { t: "h1", text: "CONDITIONS PARTICULIÈRES" },
    {
      t: "p",
      text: "Responsabilité civile décennale et responsabilité civile professionnelle des entreprises du bâtiment",
      bold: true,
    },
    {
      t: "row",
      cells: [
        { text: "Contrat n° :", x: 0 },
        { text: "CDV-2026-004718", x: 160 },
      ],
    },
    {
      t: "row",
      cells: [
        { text: "Effet :", x: 0 },
        { text: "01/01/2026 au 31/12/2026, reconduction tacite", x: 160 },
      ],
    },
    { t: "h2", text: "Assuré" },
    {
      t: "p",
      text: `${lez.nom} (SAS), SIRET ${lez.siret}, ${SIEGE_LEZ}, représentée par M. Olivier Castagné, Président.`,
    },
    { t: "h2", text: "Intermédiaire" },
    {
      t: "p",
      text: "Cabinet Valette Courtage, M. Hugo Valette, immatriculé à l'ORIAS sous le n° 19 004 512. Tél. 04 65 71 88 30, h.valette@example.org.",
    },
    { t: "h2", text: "Activités garanties" },
    {
      t: "li",
      text: "Fabrication et pose d'enseignes, de lettres découpées et de caissons lumineux.",
    },
    { t: "li", text: "Signalétique intérieure et extérieure, vitrophanie, adhésifs sur vitrage." },
    {
      t: "li",
      text: "Raccordement électrique des enseignes, en aval du point de livraison existant uniquement.",
    },
    { t: "h2", text: "Exclusions particulières" },
    { t: "li", text: "Pose à plus de 6 mètres de hauteur sans nacelle conforme." },
    { t: "li", text: "Structures autoportantes (totems, mâts) de plus de 3 mètres." },
    { t: "li", text: "Travaux de couverture et d'étanchéité, même accessoires à la pose." },
    { t: "h2", text: "Montants de garantie et franchises" },
    {
      t: "row",
      cells: [
        { text: "RC décennale (ouvrages d'habitation)", x: 0 },
        { text: "coût des réparations", x: 300 },
      ],
    },
    {
      t: "row",
      cells: [
        { text: "RC décennale (autres ouvrages)", x: 0 },
        { text: "1 500 000 € par sinistre", x: 300 },
      ],
    },
    {
      t: "row",
      cells: [
        { text: "RC professionnelle", x: 0 },
        { text: "3 000 000 € par année", x: 300 },
      ],
    },
    {
      t: "row",
      cells: [
        { text: "Franchise", x: 0 },
        { text: "1 500 € par sinistre", x: 300 },
      ],
    },
    { t: "h2", text: "Prime" },
    {
      t: "p",
      text: "Prime annuelle : 3 840,00 € TTC, payable en quatre échéances trimestrielles par prélèvement.",
    },
    {
      t: "p",
      text: "Chiffre d'affaires déclaré pour l'année 2025 : 640 000 € HT. Effectif déclaré : 6 salariés. Toute variation de plus de 20 % doit être déclarée à l'assureur dans un délai de 30 jours.",
    },
    { t: "h2", text: "Déclaration de l'assuré" },
    {
      t: "p",
      text: "L'assuré déclare n'avoir fait l'objet d'aucune résiliation par un précédent assureur au cours des trois dernières années et n'avoir déclaré aucun sinistre décennal au cours des cinq dernières années. Toute réticence ou fausse déclaration intentionnelle entraîne la nullité du contrat (article L.113-8 du Code des assurances).",
    },
    { t: "sp" },
    { t: "p", text: "Fait à Alès, le 12 décembre 2025." },
    {
      t: "row",
      cells: [
        { text: "Pour l'assureur, le courtier", x: 0 },
        { text: "L'assuré", x: 270 },
      ],
      bold: true,
    },
    {
      t: "row",
      cells: [
        { text: "Hugo Valette", x: 0 },
        { text: "Olivier Castagné", x: 270 },
      ],
    },
    { t: "signature", seed: 11, x: 0 },
    { t: "signature", seed: 7, x: 270, advance: true },
  ],
  sensibles: [
    s("CÉVENNES ASSURANCES MUTUELLES", "entreprise", "a_decider"),
    s("2 boulevard Gambetta, 30100 Alès", "adresse", "a_decider"),
    s("CDV-2026-004718", "numero_contrat"),
    s(lez.nom, "entreprise"),
    s(lez.siret, "siret"),
    s(SIEGE_LEZ, "adresse"),
    s("Olivier Castagné", "personne"),
    s("Cabinet Valette Courtage", "entreprise"),
    s("Hugo Valette", "personne"),
    s("19 004 512", "orias"),
    s("04 65 71 88 30", "telephone"),
    s("h.valette@example.org", "email"),
    s("signatures (images)", "signature"),
  ],
};

// ---------- Devis client avec logo ----------

const lignes = [
  [
    "Enseigne bandeau lumineuse LED 4000 x 600 mm, caisson aluminium, face imprimée « Les Fournils d'Oc »",
    "1",
    "2 450,00",
  ],
  ["Lettres découpées aluminium « BOULANGERIE », façade latérale, hauteur 300 mm", "1", "890,00"],
  ["Vitrophanie horaires d'ouverture et logo, adhésif microperforé", "1", "180,00"],
  ["Pose avec nacelle, raccordement sur alimentation existante", "1", "520,00"],
  ["Dépose et recyclage de l'ancienne enseigne", "1", "260,00"],
];

export const devis = {
  fichier: "devis/devis-D-2026-0142.pdf",
  meta: {
    auteur: "Olivier Castagné",
    titre: "Devis D-2026-0142 Les Fournils d'Oc",
    createur: "Microsoft Excel",
  },
  logo: { texte1: "Les Fournils", texte2: "d'Oc", sousTitre: "BOULANGERIE  -  CASTRIES" },
  pieges: [
    "logo du client en image dans l'en-tête",
    "le nom commercial du client apparaît aussi dans la désignation d'une ligne",
    "SIRET du client et de l'émetteur",
    "nom du client dans le titre du PDF",
  ],
  blocs: [
    { t: "image", ref: "logo", x: 360, w: 150, h: 75, advance: false },
    { t: "p", text: lez.nom, bold: true },
    { t: "small", text: SIEGE_LEZ },
    { t: "small", text: `SIRET ${lez.siret}  -  TVA ${lez.tva}` },
    { t: "small", text: "04 65 71 66 00  -  contact.lez@example.com" },
    { t: "sp" },
    { t: "sp" },
    { t: "h1", text: "DEVIS N° D-2026-0142" },
    {
      t: "small",
      text: "Date : 24/11/2026  -  Validité : 30 jours  -  Suivi par : Olivier Castagné",
    },
    { t: "h2", text: "Client" },
    { t: "p", text: "SARL LES FOURNILS D'OC", bold: true },
    { t: "p", text: "3 place de la Mairie, 34160 Castries" },
    { t: "p", text: `SIRET ${fournils.siret}` },
    {
      t: "p",
      text: "Contact : Mme Nadia Ferrer, gérante  -  06 39 98 52 14  -  n.ferrer@example.com",
    },
    { t: "sp" },
    {
      t: "row",
      cells: [
        { text: "Désignation", x: 0 },
        { text: "Qté", x: 380 },
        { text: "Montant HT (€)", x: 483, align: "right" },
      ],
      bold: true,
    },
    ...lignes.map(([d, q, m]) => ({
      t: "row",
      cells: [
        { text: d, x: 0, wrap: 360 },
        { text: q, x: 385 },
        { text: m, x: 483, align: "right" },
      ],
    })),
    { t: "sp" },
    {
      t: "row",
      cells: [
        { text: "Total HT", x: 300 },
        { text: "4 300,00", x: 483, align: "right" },
      ],
      bold: true,
    },
    {
      t: "row",
      cells: [
        { text: "TVA 20 %", x: 300 },
        { text: "860,00", x: 483, align: "right" },
      ],
    },
    {
      t: "row",
      cells: [
        { text: "Total TTC", x: 300 },
        { text: "5 160,00", x: 483, align: "right" },
      ],
      bold: true,
    },
    { t: "h2", text: "Conditions" },
    { t: "li", text: "Acompte de 40 % à la commande, solde à la pose." },
    { t: "li", text: "Délai de fabrication : 3 semaines après validation du BAT." },
    {
      t: "li",
      text: "Déclaration préalable de travaux et autorisation d'enseigne à la charge du client.",
    },
    { t: "sp" },
    { t: "p", text: "Bon pour accord, date et signature du client :", bold: true },
  ],
  sensibles: [
    s("LES FOURNILS D'OC", "entreprise"),
    s("Les Fournils d'Oc", "entreprise"),
    s(fournils.siret, "siret"),
    s("3 place de la Mairie, 34160 Castries", "adresse"),
    s("Nadia Ferrer", "personne"),
    s("06 39 98 52 14", "telephone"),
    s("n.ferrer@example.com", "email"),
    s("logo « Les Fournils d'Oc » (image)", "logo"),
    s(lez.nom, "entreprise"),
    s(lez.siret, "siret"),
    s(lez.tva, "tva_intracom"),
    s(SIEGE_LEZ, "adresse"),
    s("04 65 71 66 00", "telephone"),
    s("contact.lez@example.com", "email"),
    s("Olivier Castagné", "personne"),
    s("Les Fournils d'Oc (titre du PDF), Olivier Castagné (auteur)", "metadonnee"),
  ],
};
