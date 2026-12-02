import {
  APIConnectionError,
  APIConnectionTimeoutError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from "openai";

// Message en français pour une erreur d'appel à OpenAI (les messages du SDK sont en anglais).
// Les erreurs déjà rédigées par l'application sont renvoyées telles quelles.
export function openAiErrorMessage(error: unknown, model: string) {
  if (error instanceof AuthenticationError)
    return "Clé OpenAI refusée : vérifiez-la dans Paramètres › Intelligence artificielle.";
  if (error instanceof RateLimitError) {
    // Le détail d'OpenAI dit quelle limite est atteinte (requêtes ou jetons par minute, par
    // jour…) : utile pour le diagnostic, et il ne contient aucun contenu de document.
    console.error(`[openai] limite atteinte · ${error.code ?? "sans code"} · ${error.message}`);
  }
  if (error instanceof RateLimitError)
    return error.code === "insufficient_quota" || error.code === "credit_balance_exhausted"
      ? "Le crédit du compte OpenAI est épuisé."
      : "Trop de demandes envoyées à OpenAI : réessayez dans une minute.";
  if (error instanceof APIConnectionTimeoutError)
    return "OpenAI met trop de temps à répondre : réessayez dans un instant.";
  if (error instanceof APIConnectionError)
    return "OpenAI ne répond pas. Vérifiez la connexion internet.";
  if (error instanceof NotFoundError || error instanceof PermissionDeniedError)
    return `Le modèle « ${model} » n'est pas accessible avec cette clé OpenAI.`;
  if (error instanceof BadRequestError) return `Demande refusée par OpenAI (${error.message}).`;
  return error instanceof Error && error.message ? error.message : "Erreur inconnue.";
}
