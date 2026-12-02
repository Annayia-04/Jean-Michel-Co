import { createFileRoute, redirect } from "@tanstack/react-router";

// Fusionné dans « Anonymiser » (écran 3) : même geste, même feuille, deux portes (un document,
// des CV). Toutes les fonctions de cette page ont été reprises : campagne, traitement, dépôt
// multiple, résultats par fichier, boîte Gmail, file des CV à relire.
// Code d'origine conservé dans src/legacy/import.tsx.old.
export const Route = createFileRoute("/import")({
  beforeLoad: () => {
    throw redirect({ to: "/anonymiser" });
  },
});
