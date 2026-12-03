import {
  boolean,
  customType,
  date,
  index,
  integer,
  uniqueIndex,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { CandidateAnalysis, MaskedItem, CandidateIdentity } from "../../lib/candidate-types";
import type { ScoreAxis } from "../../lib/scoring";
// Imports relatifs (et non "@/") pour que drizzle-kit puisse lire ce fichier.
import {
  campaignStatuses as CAMPAIGN_STATUSES,
  criterionKinds as CRITERION_KINDS,
} from "../../lib/campaign-schema";
import {
  candidateStages as CANDIDATE_STAGES,
  eventTypes as EVENT_TYPES,
  type EventDetails,
} from "../../lib/pipeline";
import { userRoles as USER_ROLES } from "../../lib/user-schema";

export const campaigns = pgTable("campaigns", {
  id: text("id").primaryKey(), // slug lisible, utilisé dans l'URL
  title: text("title").notNull(),
  team: text("team").notNull().default(""),
  location: text("location").notNull().default(""),
  status: text("status", { enum: CAMPAIGN_STATUSES }).notNull().default("Ouverte"),
  gmailLabel: text("gmail_label").notNull().default(""),
  shortlistSize: integer("shortlist_size").notNull().default(7),
  openedAt: date("opened_at", { mode: "string" }).notNull().defaultNow(),
  // Axes de score (libellé, ce que l'IA évalue, pondération) : voir src/lib/scoring.ts.
  scoreAxes: jsonb("score_axes").$type<ScoreAxis[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Corbeille : date de mise à la corbeille (supprimée définitivement au bout de 30 jours).
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const criteria = pgTable("criteria", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade", onUpdate: "cascade" }),
  kind: text("kind", { enum: CRITERION_KINDS }).notNull().default("libre"),
  label: text("label").notNull(),
  value: text("value").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  eliminatory: boolean("eliminatory").notNull().default(false),
  position: integer("position").notNull().default(0),
});

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
});

export const CANDIDATE_STATUSES = [
  "a_relire",
  "en_analyse",
  "analyse",
  "erreur",
  "illisible",
] as const;

export const candidates = pgTable(
  "candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade", onUpdate: "cascade" }),
    seq: integer("seq").notNull(), // numéro unique dans l'outil → code CAND-001
    source: text("source", { enum: ["Dépôt PDF", "Gmail"] }).notNull(),
    fileName: text("file_name").notNull(),
    fileData: bytea("file_data").notNull(),
    // Version d'origine (avec données personnelles) : jamais envoyée à l'IA.
    originalText: text("original_text").notNull().default(""),
    identity: jsonb("identity").$type<CandidateIdentity>().notNull().default({}),
    // Version anonymisée : seule version transmise à l'IA.
    maskedText: text("masked_text").notNull().default(""),
    maskedItems: jsonb("masked_items").$type<MaskedItem[]>().notNull().default([]),
    status: text("status", { enum: CANDIDATE_STATUSES }).notNull().default("a_relire"),
    error: text("error"),
    analysis: jsonb("analysis").$type<CandidateAnalysis>(),
    score: integer("score"),
    eliminated: boolean("eliminated").notNull().default(false),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    analyzedAt: timestamp("analyzed_at", { withTimezone: true }),
    // Étape du recrutement, fixée à « à traiter » après la première analyse.
    stage: text("stage", { enum: CANDIDATE_STAGES }),
    // Origine unique (mail Gmail + pièce jointe) : empêche d'importer deux fois le même CV.
    sourceRef: text("source_ref"),
    // Corbeille : un CV de campagne mise à la corbeille porte la même date que sa campagne.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("candidates_source_ref_idx").on(t.campaignId, t.sourceRef)],
);

// Documents stockés depuis le Sas (« Stocker seulement ») : fichier d'origine (jamais envoyé à
// l'IA) et version étiquetée validée, réutilisable pour une demande à l'IA sans nouveau dépôt.
export const sasDocuments = pgTable(
  "sas_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileName: text("file_name").notNull(),
    fileData: bytea("file_data").notNull(),
    docType: text("doc_type").notNull().default("autre"),
    labeledText: text("labeled_text").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Corbeille : supprimé définitivement au bout de 30 jours.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("sas_documents_created_idx").on(t.createdAt)],
);

// Réponses de l'IA obtenues sur un document stocké : demande et réponse telles qu'échangées avec
// l'IA (avec étiquettes) ; les vrais noms sont remis à l'affichage, à partir de la table locale.
export const sasAnswers = pgTable(
  "sas_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => sasDocuments.id, { onDelete: "cascade" }),
    request: text("request").notNull(),
    answerLabeled: text("answer_labeled").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sas_answers_document_idx").on(t.documentId)],
);

// Modèles de contrat, créés dans l'outil à partir d'un contrat stocké : les données propres à
// l'ancien salarié deviennent des champs {{…}} à remplir, celles de l'employeur restent des
// étiquettes [ENTREPRISE_1] remises à la génération à partir de la table locale.
export const contractTemplates = pgTable("contract_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

// Pièces jointes relevées dans la boîte Gmail et proposées à l'import : rien n'entre dans l'outil
// sans validation. campaignId : libellé d'une campagne (CV) ; vide : boîte de réception (Sas).
export const mailSuggestions = pgTable(
  "mail_suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceRef: text("source_ref").notNull(),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    fromAddress: text("from_address").notNull().default(""),
    subject: text("subject").notNull().default(""),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    fileName: text("file_name").notNull(),
    fileData: bytea("file_data").notNull(),
    docType: text("doc_type").notNull().default("autre"),
    status: text("status", { enum: ["proposee", "importee", "ignoree"] })
      .notNull()
      .default("proposee"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mail_suggestions_source_idx").on(t.sourceRef)],
);

// Historique : parcours de chaque candidat et journal des actions (qui a fait quoi, quand).
// Les événements d'un candidat sont supprimés avec son CV (24 mois) ; les autres ne contiennent
// que des codes (CAND-012) et des libellés, jamais de nom de candidat.
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    type: text("type", { enum: EVENT_TYPES }).notNull(),
    campaignId: text("campaign_id").references(() => campaigns.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    candidateId: uuid("candidate_id").references(() => candidates.id, { onDelete: "cascade" }),
    details: jsonb("details").$type<EventDetails>().notNull().default({}),
  },
  (t) => [
    index("events_candidate_idx").on(t.candidateId),
    index("events_created_idx").on(t.createdAt),
  ],
);

export type Campaign = typeof campaigns.$inferSelect;
export type Criterion = typeof criteria.$inferSelect;
export type Candidate = typeof candidates.$inferSelect;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

// Tables de connexion, au format attendu par Better Auth (adaptateur Drizzle).
const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role", { enum: USER_ROLES }).notNull().default("recruteur"),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  // Adresse confirmée qui reçoit un code de connexion quand le téléphone n'est pas disponible.
  backupEmail: text("backup_email"),
  ...timestamps,
});

// Double authentification (plugin Better Auth « twoFactor »).
export const twoFactor = pgTable("two_factor", {
  id: text("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  verified: boolean("verified").notNull().default(true),
  failedVerificationCount: integer("failed_verification_count").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

// Table de correspondance étiquettes / vraies valeurs, chiffrée (AES-256-GCM), quand l'application
// tourne en ligne avec PostgreSQL (DATABASE_URL). Sur le PC, elle reste dans un fichier chiffré du
// dossier des données (src/server/correspondance.ts). Une seule ligne, id « principale ».
export const correspondance = pgTable("correspondance", {
  id: text("id").primaryKey(),
  sealed: text("sealed").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Paramètres de l'organisation, une ligne par section. Les secrets y sont chiffrés.
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  ...timestamps,
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  ...timestamps,
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...timestamps,
});

// Mémoire de l'assistant Jean Michel. Tout est rangé en version étiquetée ([PERSONNE_1]…) :
// les vrais noms ne sont remis qu'à l'affichage, sur ce poste, à partir de la table de
// correspondance (qui, elle, reste hors de la base). Durée de conservation : celle de l'historique.
export const assistantConversations = pgTable(
  "assistant_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    titleLabeled: text("title_labeled").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assistant_conversations_user_idx").on(t.userId, t.updatedAt)],
);

export type AssistantStep = { outil: string; pensee: string };

export const assistantMessages = pgTable(
  "assistant_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => assistantConversations.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["personne", "assistant"] }).notNull(),
    labeled: text("labeled").notNull(),
    steps: jsonb("steps").$type<AssistantStep[]>().notNull().default([]),
    // Retour de la personne sur une réponse : relu à chaque demande pour ajuster l'assistant.
    feedback: text("feedback", { enum: ["utile", "pas_utile"] }),
    feedbackNoteLabeled: text("feedback_note_labeled"),
    // Documents joints à une demande (déjà relus dans le Sas) : identifiants seulement.
    documentIds: jsonb("document_ids").$type<string[]>().notNull().default([]),
    // Tâche longue lancée depuis ce message (tri de CV…) : son avancement s'affiche dessous.
    taskId: uuid("task_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assistant_messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

// Tâches longues de l'assistant (tri de CV), menées en arrière-plan après validation du plan.
// Tout y est étiqueté : axes, consigne et résultats ne contiennent jamais un vrai nom.
export type TaskAxis = { id: string; label: string; description: string; weight: number };
export type TaskResult = {
  documentId: string;
  candidat: string;
  scores: Record<string, number>;
  total: number;
  forces: string[];
  vigilances: string[];
  synthese: string;
  erreur: string | null;
};

export const assistantTasks = pgTable(
  "assistant_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => assistantConversations.id, {
      onDelete: "cascade",
    }),
    kind: text("kind", { enum: ["tri_cv"] }).notNull(),
    status: text("status", { enum: ["en_cours", "terminee", "echec"] })
      .notNull()
      .default("en_cours"),
    documentIds: jsonb("document_ids").$type<string[]>().notNull(),
    axes: jsonb("axes").$type<TaskAxis[]>().notNull(),
    consigneLabeled: text("consigne_labeled").notNull().default(""),
    done: integer("done").notNull().default(0),
    results: jsonb("results").$type<TaskResult[]>().notNull().default([]),
    syntheseLabeled: text("synthese_labeled"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("assistant_tasks_user_idx").on(t.userId, t.createdAt)],
);

// Carnet : choses durables à retenir (préférences, habitudes), partagé par l'organisation.
export const assistantNotes = pgTable("assistant_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  labeled: text("labeled").notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
