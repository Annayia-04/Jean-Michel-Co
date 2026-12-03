// Teste l'approbation d'envoi et le dernier contrôle avant l'IA (src/server/approbation.ts et
// src/lib/controle-sortie.ts) avec un FOURNISSEUR SIMULÉ : aucune IA, aucun réseau, aucune base.
// Le Sas (askAi) et l'assistant (runAssistant) enchaînent exactement ces fonctions ; ce qui n'est
// pas couvert ici (lecture du document en base, réglages) est déclaré dans la PR.
//
// Cas vérifiés (directive du 3 décembre, § 5.1 et 5.2) : envoi normal, rejeu, autre personne,
// autre session, expiration, double clic simultané, contenu figé, nouvelle version d'un document,
// document supprimé, destination changée, bornes du registre ; blocage d'une valeur connue, d'un
// e-mail, d'un téléphone et d'un mot non vérifié, sans jamais appeler le fournisseur, et sans
// qu'aucune valeur sensible n'apparaisse dans le message d'erreur.
//
// Données entièrement inventées. Usage : npm run test:envoi

import {
  ApprobationRefusee,
  creerRegistre,
  empreinteTexte,
  envoyerApprouve,
  verifierDestination,
  verifierVersions,
  type ContenuEnvoi,
  type Destination,
  type EnvoiPrepare,
} from "../src/server/approbation";
import { SortieBloquee } from "../src/lib/controle-sortie";
import { emptyTable, pseudonymize } from "../src/lib/pseudonymize";

let echecs = 0;
let verifications = 0;
function verifier(nom: string, ok: boolean, detail = "") {
  verifications++;
  if (!ok) echecs++;
  console.log(`${ok ? "OK  " : "ÉCHEC"} ${nom}${detail ? ` (${detail})` : ""}`);
}
async function refus(fn: () => unknown | Promise<unknown>, type: new (...a: never[]) => Error) {
  try {
    await fn();
    return null;
  } catch (error) {
    return error instanceof type ? error : null;
  }
}

// Fournisseur simulé : compte les appels et garde ce qu'il a reçu.
const appels: { system: string; user: string; modele: string }[] = [];
const fournisseur = async (e: EnvoiPrepare) => {
  appels.push({ system: e.system, user: e.user, modele: e.destination.modele });
  await new Promise((r) => setTimeout(r, 5));
  return "Réponse simulée concernant [PERSONNE_1].";
};

// Table de correspondance fictive, construite en mémoire.
const table = emptyTable();
const document = pseudonymize(
  "Contrat de travail entre la société Enseignes Fictives SARL et Mme Jeanne Exemple, assistante commerciale.",
  table,
).text;
const valeurConnue = table.entries.find((e) => e.kind === "PERSONNE")?.value ?? "";

const local: Destination = {
  provider: "ollama",
  modele: "modele-simule:3b",
  cle: "ollama:modele-simule:3b",
  libelle: "Modèle local simulé, sur ce poste",
  horsDuPoste: false,
};
const contenu = (demande: string, accepte: string[] = []): ContenuEnvoi => ({
  origine: "sas:doc-1",
  system: "Consignes simulées : reprends les étiquettes telles quelles.",
  user: `${demande}\n\n---\n${document}`,
  documents: [{ id: "doc-1", empreinte: empreinteTexte(document) }],
  destination: local,
  canaux: [{ nom: "La demande", texte: demande, verifierMots: true, motsAcceptes: accepte }],
});

let horloge = 1_000_000;
const registre = creerRegistre({ ttlMs: 15 * 60_000, maintenant: () => horloge });
const alice = { userId: "u-alice", sessionId: "s-alice-1" };

console.log("--- Approbation (§ 5.2) ---");
{
  verifier("table fictive construite", valeurConnue.length > 0 && !document.includes(valeurConnue));

  // 1. Envoi normal : le fournisseur reçoit exactement le contenu montré.
  const e = registre.preparer(alice, contenu("Résume ce document en 5 lignes."));
  const r = await envoyerApprouve(registre.consommer(e.id, alice), table, fournisseur);
  verifier(
    "envoi approuvé : fournisseur appelé une fois avec le contenu exact",
    appels.length === 1 && appels[0]!.user === e.user && appels[0]!.system === e.system && !!r,
  );
  verifier(
    "modèle de l'approbation transmis au fournisseur",
    appels[0]?.modele === "modele-simule:3b",
  );

  // 2. Rejeu du même jeton.
  verifier(
    "rejeu refusé",
    !!(await refus(() => registre.consommer(e.id, alice), ApprobationRefusee)),
  );

  // 3. Autre personne, autre session : refus, et l'approbation de la titulaire reste utilisable.
  const e2 = registre.preparer(alice, contenu("Liste les obligations de chaque partie."));
  verifier(
    "autre personne refusée",
    !!(await refus(
      () => registre.consommer(e2.id, { userId: "u-bob", sessionId: "s-bob" }),
      ApprobationRefusee,
    )),
  );
  verifier(
    "même personne, autre session refusée",
    !!(await refus(
      () => registre.consommer(e2.id, { ...alice, sessionId: "s-alice-2" }),
      ApprobationRefusee,
    )),
  );
  verifier(
    "titulaire : approbation toujours valable après ces tentatives",
    registre.consommer(e2.id, alice).id === e2.id,
  );

  // 4. Expiration.
  const e3 = registre.preparer(alice, contenu("Résume ce document."));
  horloge += 15 * 60_000 + 1;
  verifier(
    "approbation expirée refusée",
    !!(await refus(() => registre.consommer(e3.id, alice), ApprobationRefusee)),
  );

  // 5. Double clic simultané : un seul envoi part.
  const avant = appels.length;
  const e4 = registre.preparer(alice, contenu("Résume ce document."));
  const envoyer = async () => envoyerApprouve(registre.consommer(e4.id, alice), table, fournisseur);
  const resultats = await Promise.allSettled([envoyer(), envoyer()]);
  verifier(
    "double envoi simultané : un seul appel au fournisseur",
    appels.length - avant === 1 && resultats.filter((x) => x.status === "fulfilled").length === 1,
  );

  // 6. Contenu figé : impossible à modifier après la préparation.
  const e5 = registre.preparer(alice, contenu("Résume ce document."));
  const modif = await refus(() => {
    (e5 as { user: string }).user = "autre texte";
  }, TypeError);
  const modifDestination = await refus(() => {
    (e5.destination as { cle: string }).cle = "openai:autre";
  }, TypeError);
  verifier("contenu figé (message et destination non modifiables)", !!modif && !!modifDestination);
  verifier(
    "contenu intact après tentative",
    registre.consommer(e5.id, alice).user.startsWith("Résume"),
  );

  // 7. Nouvelle demande pour le même document : l'ancienne approbation est caduque.
  const e6 = registre.preparer(alice, contenu("Première formulation."));
  const e7 = registre.preparer(alice, contenu("Formulation modifiée."));
  verifier(
    "demande modifiée : l'approbation précédente est annulée",
    !!(await refus(() => registre.consommer(e6.id, alice), ApprobationRefusee)) &&
      registre.consommer(e7.id, alice).id === e7.id,
  );

  // 8. Document : nouvelle version validée, ou supprimé, depuis l'approbation.
  const e8 = registre.preparer(alice, contenu("Résume ce document."));
  const pris = registre.consommer(e8.id, alice);
  verifier(
    "nouvelle version du document refusée",
    !!(await refus(
      () => verifierVersions(pris, new Map([["doc-1", empreinteTexte(document + " modifié")]])),
      ApprobationRefusee,
    )),
  );
  verifier(
    "document supprimé refusé",
    !!(await refus(() => verifierVersions(pris, new Map([["doc-1", null]])), ApprobationRefusee)),
  );
  verifier(
    "même version acceptée",
    !(await refus(
      () => verifierVersions(pris, new Map([["doc-1", empreinteTexte(document)]])),
      ApprobationRefusee,
    )),
  );

  // 9. Destination changée dans les Réglages entre l'approbation et l'envoi.
  verifier(
    "destination changée refusée",
    !!(await refus(
      () =>
        verifierDestination(pris, {
          ...local,
          provider: "openai",
          modele: "m",
          cle: "openai:m",
          horsDuPoste: true,
        }),
      ApprobationRefusee,
    )),
  );

  // 10. Bornes : 5 en attente par personne (la plus ancienne tombe), 200 au total.
  const petit = creerRegistre({
    ttlMs: 60_000,
    maxParPersonne: 2,
    maxTotal: 3,
    maintenant: () => horloge,
  });
  const a1 = petit.preparer(alice, { ...contenu("a"), origine: "o1" });
  petit.preparer(alice, { ...contenu("b"), origine: "o2" });
  petit.preparer(alice, { ...contenu("c"), origine: "o3" });
  verifier(
    "borne par personne : la plus ancienne est retirée",
    !petit.existe(a1.id) && petit.taille() === 2,
  );
  petit.preparer({ userId: "u-bob", sessionId: "s" }, { ...contenu("d"), origine: "o4" });
  verifier(
    "borne totale : refus au-delà",
    !!(await refus(
      () =>
        petit.preparer({ userId: "u-carl", sessionId: "s" }, { ...contenu("e"), origine: "o5" }),
      ApprobationRefusee,
    )),
  );
}

console.log(
  "\n--- Contrôle avant l'appel (§ 5.1) : le fournisseur n'est jamais appelé si l'envoi bloque ---",
);
{
  const cas: { nom: string; demande: string; secret: string }[] = [
    {
      nom: "valeur connue de la table",
      demande: `Compare avec le contrat de ${valeurConnue}.`,
      secret: valeurConnue,
    },
    {
      nom: "e-mail inconnu de la table",
      demande: "Écris à jeanne.exemple@exemple.test pour la relancer.",
      secret: "jeanne.exemple@exemple.test",
    },
    {
      nom: "téléphone inconnu de la table",
      demande: "Rappelle le 06 12 34 56 78 demain.",
      secret: "06 12 34 56 78",
    },
    {
      nom: "téléphone international",
      demande: "Son numéro : +33 6 12 34 56 78.",
      secret: "+33 6 12 34 56 78",
    },
    {
      nom: "nom propre non vérifié",
      demande: "Compare avec le contrat de Martine Inventée.",
      secret: "Martine Inventée",
    },
  ];
  for (const c of cas) {
    const avant = appels.length;
    const e = registre.preparer(alice, contenu(c.demande));
    const erreur = await refus(
      () => envoyerApprouve(registre.consommer(e.id, alice), table, fournisseur),
      SortieBloquee,
    );
    verifier(`${c.nom} : bloqué, fournisseur non appelé`, !!erreur && appels.length === avant);
    verifier(
      `${c.nom} : aucune valeur dans le message d'erreur`,
      !!erreur && !erreur.message.includes(c.secret),
      erreur?.message.slice(0, 90),
    );
  }
  // Un mot confirmé « pas confidentiel » par la personne lève le blocage, rien d'autre.
  const avant = appels.length;
  const e = registre.preparer(
    alice,
    contenu("Compare avec le contrat de Martine Inventée.", ["Martine Inventée"]),
  );
  await envoyerApprouve(registre.consommer(e.id, alice), table, fournisseur);
  verifier("mot confirmé par la personne : envoi accepté", appels.length === avant + 1);
  // Consignes système contrôlées elles aussi.
  const avant2 = appels.length;
  const e2 = registre.preparer(alice, {
    ...contenu("Résume."),
    system: `Consignes : écrire à ${valeurConnue}.`,
  });
  verifier(
    "valeur connue dans les consignes système : bloqué",
    !!(await refus(
      () => envoyerApprouve(registre.consommer(e2.id, alice), table, fournisseur),
      SortieBloquee,
    )) && appels.length === avant2,
  );
}

console.log(
  `\n${verifications} vérifications exécutées, 0 ignorée. ${echecs ? `${echecs} échec(s).` : "Tout est conforme."}`,
);
process.exit(echecs ? 1 : 0);
