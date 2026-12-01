import OpenAI from "openai";
import {
  analysisJsonSchemaFor,
  analysisSchema,
  type CandidateAnalysis,
} from "../lib/candidate-types";
import { campaignAxes, scoreBreakdown, type ScoreAxis } from "../lib/scoring";
import type { Campaign, Criterion } from "./db/schema";
import { getOpenAiConfig, getStoredSettings } from "./settings";

// Le nom de l'organisation et le contexte métier viennent des Paramètres ; les axes de notation,
// de la campagne.
const systemPrompt = (
  orgName: string,
  context: string,
  axes: ScoreAxis[],
) => `Tu es l'assistant de pré-tri des candidatures de ${orgName}.
Contexte de l'organisation : ${context || "non précisé"}
Tu reçois un CV ANONYMISÉ : les données personnelles ont été remplacées par des balises comme [CANDIDAT], [EMAIL], [ADRESSE], [ÂGE]. N'essaie jamais de les deviner.

Règles éthiques impératives :
- Évalue uniquement les axes de notation et les critères de la campagne.
- Ne tiens jamais compte de l'âge, du genre, de l'origine, de la nationalité, de la situation familiale, de la santé, de la religion, du lieu de résidence ou de tout autre critère discriminatoire, même s'il transparaît dans le texte.
- Une période d'inactivité se signale de façon neutre, sans jugement : c'est un sujet à aborder en entretien, pas un défaut.
- Si une information manque, dis-le (« incertain », « Non renseigné ») au lieu de supposer.

Notation (scores : un entier de 0 à 100 par axe, sous son identifiant exact) :
${axes.map((a) => `- ${a.id} (${a.label}) : ${a.description || "à apprécier au regard du poste et du contexte ci-dessus."}`).join("\n")}

Contenu attendu, en français, concis :
- criteria : une entrée par critère fourni, avec son identifiant exact, « oui », « non » ou « incertain », et une justification courte.
- flags : 2 à 4 drapeaux de 2 à 5 mots (« positif » ou « attention »).
- strengths : 2 à 4 points forts. concerns : 1 à 3 zones d'attention formulées avec bienveillance.
- summary : une ou deux phrases de synthèse.
- questions : exactement 10 questions ouvertes et courtes pour l'entretien, servant de points de discussion (thèmes variés adaptés au poste : parcours, relation client, organisation et priorités, outils, travail avec l'atelier et les poseurs, communication, gestion des imprévus, motivation), chacune avec une relance. Appuie-toi sur le parcours du candidat, notamment ses zones d'attention.
- situations : exactement 3 mises en situation de travail, réalistes dans ce contexte (client mécontent, urgence de planning, erreur sur un devis…), avec ce qu'il faut observer.
L'objectif est d'aider à mener des entretiens structurés d'environ 30 minutes.`;

function describeCampaign(
  campaign: Campaign,
  axes: ScoreAxis[],
  criteria: Criterion[],
  equivalences: string,
) {
  const active = criteria.filter((c) => c.enabled);
  const lines = active.map((c) => {
    // Les diplômes acceptés à la place (Paramètres) complètent chaque critère de diplôme.
    const equivalent =
      c.kind === "diplome" && equivalences ? ` (ou équivalent accepté : ${equivalences})` : "";
    return `- id=${c.id} | ${c.label} : ${c.value || "(sans valeur)"}${equivalent}${c.eliminatory ? " | ÉLIMINATOIRE" : ""}`;
  });
  return [
    `Poste : ${campaign.title}${campaign.team ? ` (${campaign.team})` : ""}`,
    `Pondération : ${axes.map((a) => `${a.label} ${a.weight} %`).join(", ")}.`,
    active.length ? `Critères de pré-tri :\n${lines.join("\n")}` : "Aucun critère de pré-tri.",
  ].join("\n");
}

export type AnalysisOutcome = {
  analysis: CandidateAnalysis;
  score: number;
  eliminated: boolean;
};

export async function analyzeCv(
  maskedText: string,
  campaign: Campaign,
  criteria: Criterion[],
): Promise<AnalysisOutcome> {
  const [{ apiKey, model }, settings] = await Promise.all([getOpenAiConfig(), getStoredSettings()]);
  if (!apiKey) {
    throw new Error(
      "Aucune clé OpenAI : renseignez-la dans Paramètres › Intelligence artificielle.",
    );
  }

  const axes = campaignAxes(campaign);
  const client = new OpenAI({ apiKey, timeout: 120_000, maxRetries: 2 });
  const response = await client.responses.create({
    model,
    store: false, // OpenAI ne conserve pas la réponse
    input: [
      {
        role: "system",
        content: systemPrompt(settings.organisation.name, settings.organisation.aiContext, axes),
      },
      {
        role: "user",
        content: `${describeCampaign(campaign, axes, criteria, settings.criteres.equivalences)}\n\nCV anonymisé :\n"""\n${maskedText}\n"""`,
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "analyse_cv",
        strict: true,
        schema: analysisJsonSchemaFor(axes),
      },
    },
  });

  if (response.status !== "completed" || !response.output_text) {
    throw new Error(`Réponse incomplète de l'IA (${response.status}).`);
  }
  const analysis = analysisSchema.parse(JSON.parse(response.output_text));
  if (axes.some((a) => typeof analysis.scores[a.id] !== "number")) {
    throw new Error("Réponse incomplète de l'IA (note manquante pour un axe).");
  }

  // Le score est calculé ici, de façon transparente, à partir des notes et de la pondération
  // (même calcul que l'affichage : somme des points de chaque axe).
  const score = scoreBreakdown(analysis.scores, axes).total;
  const eliminatoryIds = new Set(
    criteria.filter((c) => c.enabled && c.eliminatory).map((c) => c.id),
  );
  const eliminated = analysis.criteria.some(
    (c) => eliminatoryIds.has(c.criterionId) && c.met === "non",
  );
  return { analysis, score, eliminated };
}
