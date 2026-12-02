import { createFileRoute, redirect } from "@tanstack/react-router";

// Les trois cartes de cette page (« avenant CDI », « nouveau salarié », « export Word à venir »)
// sont exactement l'écran 10 (« Créer »). Code d'origine dans src/legacy/contrats.tsx.old.
export const Route = createFileRoute("/contrats")({
  beforeLoad: () => {
    throw redirect({ to: "/creer" });
  },
});
