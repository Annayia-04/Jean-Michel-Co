import { createFileRoute, redirect } from "@tanstack/react-router";

// La corbeille est un filtre de « Dossiers » (écran 12), pas un écran à part : une seule liste,
// un seul endroit où ranger. Code d'origine dans src/legacy/corbeille.tsx.old.
export const Route = createFileRoute("/corbeille")({
  beforeLoad: () => {
    throw redirect({ to: "/dossiers" });
  },
});
