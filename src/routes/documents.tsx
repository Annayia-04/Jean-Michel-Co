import { createFileRoute, redirect } from "@tanstack/react-router";

// Doublon de l'écran 12 de la maquette (« Dossiers ») : la même liste, les mêmes filtres, mais
// sans le rail ni la feuille. Le code d'origine est gardé dans src/legacy/documents.tsx.old pour
// que rien ne se perde avant le premier commit. On redirige plutôt que de supprimer : les liens
// internes et les favoris continuent de fonctionner.
export const Route = createFileRoute("/documents")({
  beforeLoad: () => {
    throw redirect({ to: "/dossiers" });
  },
});
