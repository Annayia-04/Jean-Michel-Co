import type { Destination } from "./approbation";
import { controlerSortie } from "./controle-sortie";
import { openAiErrorMessage } from "./openai-errors";
import { getAiConfig } from "./settings";
import { demarrerMoteur, suivreGeneration } from "./runtime-local";

// Point d'entrée unique de l'IA qui rédige (Sas, analyse des CV, consigne de la recruteuse).
// Le fournisseur se choisit dans Paramètres › Intelligence artificielle :
// - « openai » : API OpenAI avec la clé enregistrée, sans conservation (store: false) ;
// - « ollama » : modèle Mistral servi par Ollama sur cet ordinateur, rien ne sort du poste.
// Les erreurs sont renvoyées en français, prêtes à afficher.

type JsonFormat = { name: string; schema: Record<string, unknown> };

export type GenerateOptions = {
  system: string;
  user: string;
  // Réponse JSON conforme à ce schéma (format « strict » d'OpenAI, accepté aussi par Ollama).
  json?: JsonFormat;
  // Délai et nouvelles tentatives côté OpenAI (le mode local a son propre délai, plus long).
  timeoutMs?: number;
  maxRetries?: number;
  // Fournisseur imposé (l'assistant a son propre réglage) ; sinon celui des Paramètres.
  provider?: "openai" | "ollama";
  // Modèle imposé : celui de l'approbation, pour qu'un changement de réglage entre la validation
  // et l'envoi ne fasse pas partir le texte vers un autre modèle que celui montré.
  model?: string;
  // Délai propre au modèle local (plus lent) ; par défaut 10 minutes.
  localTimeoutMs?: number;
  // Annulation par l'appelant (budget de l'assistant dépassé, page fermée…), transmise au moteur.
  signal?: AbortSignal;
};

// Marque ajoutée à une réponse en texte libre coupée par la limite de longueur : la personne doit
// savoir que la fin manque, plutôt que de lire une réponse tronquée comme si elle était complète.
export const REPONSE_COUPEE =
  "\n\n[Réponse coupée avant la fin : limite de longueur atteinte. Posez une question plus précise ou découpez le document.]";

// Sur un ordinateur sans carte graphique, une longue réponse peut prendre plusieurs minutes.
const LOCAL_TIMEOUT_MS = 10 * 60_000;
// Fenêtre de lecture du modèle local. 16 384 tenait sur le papier, mais sur une carte de 4 Go le
// cache d'attention occupe alors près de la moitié de la mémoire et la génération s'écroule :
// mesuré, une demande restait sans réponse après trois minutes. 8 192 suffit à un contrat de
// plusieurs pages et laisse la carte respirer.
const LOCAL_CONTEXT_TOKENS = 8_192;

export const NO_OPENAI_KEY =
  "Aucune clé OpenAI : renseignez-la dans Paramètres › Intelligence artificielle, ou choisissez le modèle local.";

// Destination réelle d'un envoi, telle qu'affichée avant confirmation et liée à l'approbation.
export async function destinationIa(provider?: "openai" | "ollama"): Promise<Destination> {
  const config = await getAiConfig();
  const p = provider ?? config.provider;
  return p === "ollama"
    ? {
        provider: p,
        modele: config.ollama.model,
        cle: `ollama:${config.ollama.model}`,
        libelle: `Modèle local ${config.ollama.model}, sur ce poste`,
        horsDuPoste: false,
      }
    : {
        provider: p,
        modele: config.openai.model,
        cle: `openai:${config.openai.model}`,
        libelle: `OpenAI ${config.openai.model}, hors de ce poste`,
        horsDuPoste: true,
      };
}

export async function generateText(options: GenerateOptions): Promise<string> {
  // Filet commun à tous les appels (Sas, assistant, analyse, consigne) : aucune valeur connue de
  // la table de correspondance ne part, ni dans le message, ni dans les consignes système.
  // Les contrôles propres à chaque canal (mots à vérifier d'une demande libre) ont lieu avant.
  await controlerSortie([
    { nom: "Le message", texte: options.user },
    { nom: "Les consignes", texte: options.system },
  ]);
  const config = await getAiConfig();
  if ((options.provider ?? config.provider) === "ollama") {
    // Le moteur vit dans le dossier de données de l'application : on s'assure qu'il tourne avant
    // de lui parler, sinon le premier message d'un poste neuf échoue sans raison visible.
    await demarrerMoteur();
    // Le déchargement après inactivité ne doit pas tomber pendant une génération en cours.
    return suivreGeneration(() =>
      ollamaChat({ ...config.ollama, model: options.model ?? config.ollama.model }, options),
    );
  }
  return openAiResponse({ ...config.openai, model: options.model ?? config.openai.model }, options);
}

// Réponse JSON validée par `parse` (un schéma zod). Le modèle local se trompe parfois de format :
// on lui laisse une seconde chance avant d'abandonner.
export async function generateJson<T>(
  options: GenerateOptions & { json: JsonFormat },
  parse: (value: unknown) => T,
): Promise<T> {
  const provider = options.provider ?? (await getAiConfig()).provider;
  const attempts = provider === "ollama" ? 2 : 1;
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    const raw = await generateText(options);
    try {
      return parse(JSON.parse(raw));
    } catch (error) {
      lastError = error;
      console.error(`Réponse de l'IA au mauvais format (essai ${i + 1}/${attempts})`, error);
    }
  }
  throw new Error(
    provider === "ollama"
      ? "Le modèle local a répondu dans un format inattendu : réessayez, ou choisissez un modèle plus grand."
      : `Réponse de l'IA au mauvais format (${lastError instanceof Error ? lastError.message : "inconnu"}).`,
  );
}

async function openAiResponse(
  config: { apiKey: string | null; model: string },
  options: GenerateOptions,
): Promise<string> {
  if (!config.apiKey) throw new Error(NO_OPENAI_KEY);
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({
    apiKey: config.apiKey,
    timeout: options.timeoutMs ?? 120_000,
    maxRetries: options.maxRetries ?? 1,
  });
  try {
    const response = await client.responses.create(
      {
        model: config.model,
        store: false, // OpenAI ne conserve pas la réponse
        input: [
          { role: "system", content: options.system },
          { role: "user", content: options.user },
        ],
        ...(options.json
          ? {
              text: {
                format: {
                  type: "json_schema" as const,
                  name: options.json.name,
                  strict: true,
                  schema: options.json.schema,
                },
              },
            }
          : {}),
      },
      options.signal ? { signal: options.signal } : undefined,
    );
    if (options.json && response.status !== "completed") {
      throw new Error(`Réponse incomplète de l'IA (${response.status}).`);
    }
    const texte = response.output_text?.trim() ?? "";
    return response.status === "incomplete" && texte ? texte + REPONSE_COUPEE : texte;
  } catch (error) {
    throw new Error(openAiErrorMessage(error, config.model));
  }
}

type OllamaChatResponse = {
  message?: { content?: string };
  done_reason?: string;
  error?: string;
};

async function ollamaChat(
  config: { url: string; model: string },
  options: GenerateOptions,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(new URL("/api/chat", config.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        // Le modèle reste en mémoire dix minutes après le dernier appel, pas cinq heures : sur un
        // poste à 4 Go de mémoire vidéo, un modèle résident empêche tout le reste. Le moteur le
        // décharge aussi de lui-même après inactivité (voir runtime-local.ts).
        keep_alive: "10m",
        // Réponse au fil de l'eau : sans cela, Ollama n'envoie rien avant la fin, et Node coupe
        // la connexion au bout de 5 minutes d'attente (délai fixe de fetch), même avec un délai
        // plus long demandé ici.
        stream: true,
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user },
        ],
        ...(options.json ? { format: options.json.schema } : {}),
        options: {
          temperature: options.json ? 0 : 0.3,
          num_ctx: LOCAL_CONTEXT_TOKENS,
          // Plafond de génération : sans lui, un petit modèle part parfois en boucle et dépasse
          // la minute d'attente alors que la réponse utile tenait en quelques lignes.
          num_predict: 900,
        },
      }),
      signal: AbortSignal.any([
        AbortSignal.timeout(options.localTimeoutMs ?? LOCAL_TIMEOUT_MS),
        ...(options.signal ? [options.signal] : []),
      ]),
    });
  } catch (error) {
    throw new Error(ollamaNetworkMessage(error, config.url));
  }
  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => ({}))) as OllamaChatResponse;
    throw new Error(ollamaStatusMessage(response.status, data.error, config.model));
  }

  // Une ligne JSON par morceau de réponse ; la dernière porte done_reason.
  let answer = "";
  let doneReason: string | undefined;
  let buffer = "";
  const decoder = new TextDecoder();
  const handle = (line: string) => {
    if (!line.trim()) return;
    const chunk = JSON.parse(line) as OllamaChatResponse;
    // Erreur en cours de route (mémoire insuffisante, modèle qui ne se charge pas…).
    if (chunk.error) throw new Error(`Ollama a interrompu la réponse (${chunk.error}).`);
    answer += chunk.message?.content ?? "";
    if (chunk.done_reason) doneReason = chunk.done_reason;
  };
  try {
    const reader = response.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(handle);
    }
    handle(buffer + decoder.decode());
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Ollama a interrompu")) throw error;
    throw new Error(ollamaNetworkMessage(error, config.url));
  }
  if (options.json && doneReason === "length") {
    throw new Error(
      "Réponse du modèle local coupée avant la fin : le document est peut-être trop long.",
    );
  }
  answer = answer.trim();
  if (answer && doneReason === "length") answer += REPONSE_COUPEE;
  if (!answer) {
    throw new Error(
      "Le modèle local n'a rien répondu : l'ordinateur manque peut-être de mémoire. Fermez des applications, puis réessayez.",
    );
  }
  return answer;
}

export function ollamaNetworkMessage(error: unknown, url: string) {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return "Le modèle local met trop de temps à répondre : réessayez avec un document plus court ou un modèle plus petit.";
  }
  return `Ollama ne répond pas à l'adresse ${url} : vérifiez qu'il est lancé sur cet ordinateur.`;
}

export function ollamaStatusMessage(status: number, detail: string | undefined, model: string) {
  if (status === 404) {
    return `Le modèle « ${model} » n'est pas installé dans Ollama. Installez-le avec la commande : ollama pull ${model}`;
  }
  return `Ollama a refusé la demande${detail ? ` (${detail})` : ` (erreur ${status})`}.`;
}
