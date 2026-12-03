import { createHash, randomUUID } from "node:crypto";
import { examinerSortie, SortieBloquee, type Canal } from "../lib/controle-sortie";
import type { Table } from "../lib/pseudonymize";

// Approbation d'un envoi vers une IA (directive d'intégration du 3 décembre, § 5.2).
//
// Partie pure (ni base, ni réseau, ni réglages) : testée seule par scripts/tester-envoi-approuve.ts
// avec un fournisseur simulé. Le Sas et l'assistant s'en servent tous les deux.
//
// Règles tenues ici :
// - ce qui part est figé au moment de la préparation : consignes, message, documents et leur
//   version (empreinte du texte étiqueté), fournisseur, modèle, destination. La personne voit ce
//   contenu complet, et c'est ce contenu exact qui part, rien d'autre ;
// - l'approbation est liée à la personne ET à sa session : une autre session de la même personne,
//   ou une autre personne, ne peut pas s'en servir ;
// - usage unique, consommée sans attente (pas d'`await` entre la lecture et l'effacement) : deux
//   clics simultanés ne font pas deux envois ;
// - durée limitée ; nombre d'approbations en attente borné (par personne et au total) ;
// - si un document a changé depuis (nouvelle version validée), on refuse : jamais une version plus
//   récente sous une approbation donnée pour une autre ;
// - le contrôle commun (src/lib/controle-sortie.ts) est refait juste avant l'appel au fournisseur :
//   s'il bloque, le fournisseur n'est jamais appelé.

export type Destination = {
  provider: "openai" | "ollama";
  modele: string;
  // « ollama:qwen2.5:3b », « openai:gpt-… » : ce qui doit être identique au moment de l'envoi.
  cle: string;
  libelle: string;
  horsDuPoste: boolean;
};

export type VersionDocument = { id: string; empreinte: string };

export type ContenuEnvoi = {
  // Où l'envoi a été préparé, et à quoi il se rattache (une conversation, un document du Sas) :
  // une nouvelle préparation pour le même objet rend la précédente caduque.
  origine: string;
  system: string;
  user: string;
  documents: VersionDocument[];
  destination: Destination;
  // Canaux supplémentaires à contrôler (demande libre avec ses mots confirmés, par exemple).
  canaux: Canal[];
};

export type EnvoiPrepare = Readonly<
  ContenuEnvoi & {
    id: string;
    userId: string;
    sessionId: string;
    creeLe: number;
    expireLe: number;
    empreinte: string;
  }
>;

export class ApprobationRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApprobationRefusee";
  }
}

export const empreinteTexte = (texte: string) =>
  createHash("sha256").update(texte, "utf8").digest("hex");

function empreinteContenu(c: ContenuEnvoi, userId: string, sessionId: string) {
  return empreinteTexte(
    JSON.stringify([
      userId,
      sessionId,
      c.origine,
      c.system,
      c.user,
      c.documents.map((d) => [d.id, d.empreinte]),
      c.destination.cle,
      c.canaux.map((k) => [k.nom, k.texte, !!k.verifierMots, k.motsAcceptes ?? []]),
    ]),
  );
}

function figer<T>(objet: T): T {
  if (objet && typeof objet === "object") {
    for (const v of Object.values(objet)) figer(v);
    Object.freeze(objet);
  }
  return objet;
}

export type Personne = { userId: string; sessionId: string };

export function creerRegistre(options: {
  ttlMs: number;
  maxParPersonne?: number;
  maxTotal?: number;
  maintenant?: () => number;
}) {
  const maintenant = options.maintenant ?? Date.now;
  const maxParPersonne = options.maxParPersonne ?? 5;
  const maxTotal = options.maxTotal ?? 200;
  const envois = new Map<string, EnvoiPrepare>();

  function balayer() {
    const t = maintenant();
    for (const [k, v] of envois) if (v.expireLe <= t) envois.delete(k);
  }

  function preparer(qui: Personne, contenu: ContenuEnvoi): EnvoiPrepare {
    balayer();
    // Même personne, même objet : la préparation précédente ne vaut plus (demande modifiée).
    for (const [k, v] of envois) {
      if (v.userId === qui.userId && v.origine === contenu.origine) envois.delete(k);
    }
    const siens = [...envois.values()]
      .filter((v) => v.userId === qui.userId)
      .sort((a, b) => a.creeLe - b.creeLe);
    while (siens.length >= maxParPersonne) envois.delete(siens.shift()!.id);
    if (envois.size >= maxTotal) {
      throw new ApprobationRefusee(
        "Trop d'envois en attente sur ce poste : réessayez dans quelques minutes.",
      );
    }
    const creeLe = maintenant();
    const copie = structuredClone(contenu);
    const envoi: EnvoiPrepare = figer({
      ...copie,
      id: randomUUID(),
      userId: qui.userId,
      sessionId: qui.sessionId,
      creeLe,
      expireLe: creeLe + options.ttlMs,
      empreinte: empreinteContenu(copie, qui.userId, qui.sessionId),
    });
    envois.set(envoi.id, envoi);
    return envoi;
  }

  // Synchrone de bout en bout : la lecture et l'effacement se font sans rendre la main.
  function consommer(id: string, qui: Personne): EnvoiPrepare {
    const envoi = envois.get(id);
    if (!envoi) {
      throw new ApprobationRefusee("Envoi inconnu ou déjà parti : préparez-le à nouveau.");
    }
    // Une autre personne ou une autre session : refus, sans effacer l'approbation de la titulaire.
    if (envoi.userId !== qui.userId || envoi.sessionId !== qui.sessionId) {
      throw new ApprobationRefusee(
        "Cet envoi a été préparé dans une autre session : préparez-le à nouveau.",
      );
    }
    envois.delete(id);
    if (envoi.expireLe <= maintenant()) {
      throw new ApprobationRefusee(
        "Approbation expirée : relisez puis préparez l'envoi à nouveau.",
      );
    }
    if (empreinteContenu(envoi, envoi.userId, envoi.sessionId) !== envoi.empreinte) {
      throw new ApprobationRefusee("Contenu modifié depuis l'approbation : rien n'est parti.");
    }
    return envoi;
  }

  return {
    preparer,
    consommer,
    balayer,
    taille: () => envois.size,
    existe: (id: string) => envois.has(id),
  };
}

export type Registre = ReturnType<typeof creerRegistre>;

// Versions actuelles des documents : toute différence avec la version approuvée bloque l'envoi.
export function verifierVersions(envoi: EnvoiPrepare, actuelles: Map<string, string | null>) {
  for (const d of envoi.documents) {
    const actuelle = actuelles.get(d.id);
    if (!actuelle) {
      throw new ApprobationRefusee(
        "Un document de l'envoi a été supprimé depuis l'approbation : rien n'est parti.",
      );
    }
    if (actuelle !== d.empreinte) {
      throw new ApprobationRefusee(
        "Un document a changé depuis votre approbation (nouvelle version validée) : rien n'est parti. Vérifiez puis renvoyez.",
      );
    }
  }
}

export function verifierDestination(envoi: EnvoiPrepare, actuelle: Destination) {
  if (actuelle.cle !== envoi.destination.cle) {
    throw new ApprobationRefusee(
      "La destination a changé dans les Réglages depuis votre approbation : rien n'est parti. Vérifiez puis renvoyez.",
    );
  }
}

// Dernier contrôle puis appel du fournisseur. Le contrôle porte sur tout ce qui part (consignes,
// message) et sur les canaux propres à l'envoi ; s'il bloque, `appeler` n'est jamais exécuté.
export function controlerEnvoi(envoi: EnvoiPrepare, table: Table) {
  const blocages = examinerSortie(
    [
      { nom: "Les consignes", texte: envoi.system },
      { nom: "Le message", texte: envoi.user },
      ...envoi.canaux,
    ],
    table,
  );
  if (blocages.length) throw new SortieBloquee(blocages);
}

export async function envoyerApprouve<T>(
  envoi: EnvoiPrepare,
  table: Table,
  appeler: (envoi: EnvoiPrepare) => Promise<T>,
): Promise<T> {
  controlerEnvoi(envoi, table);
  return appeler(envoi);
}
