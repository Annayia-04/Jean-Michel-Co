import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

// Client Better Auth côté navigateur (appelle /api/auth/* sur le même domaine).
// La page de connexion gère elle-même l'étape du code de double authentification.
export const authClient = createAuthClient({ plugins: [twoFactorClient()] });

// Évite les redirections vers un autre site après connexion.
export function safeRedirect(target: string | undefined) {
  return target && target.startsWith("/") && !target.startsWith("//") ? target : "/";
}
