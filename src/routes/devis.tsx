import { createFileRoute } from "@tanstack/react-router";
import { ActionCards } from "@/components/ActionCards";
import { AppShell } from "@/components/AppShell";

export const Route = createFileRoute("/devis")({
  head: () => ({
    meta: [{ name: "description", content: "Devis et appels d'offres : analyse avec l'IA sans révéler clients ni fournisseurs." }],
  }),
  component: DevisPage,
});

function DevisPage() {
  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">Devis</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Déposez un devis ou un appel d'offres : clients, fournisseurs, contacts et numéros sont remplacés par des
        étiquettes avant l'envoi à l'IA, y compris pour un document sous accord de confidentialité.
      </p>
      <ActionCards
        actions={[
          {
            title: "Analyser un devis",
            text: "Prestations incluses et exclues, cohérence des prix, conditions, points à négocier.",
            type: "devis",
            demande: "devis",
          },
          {
            title: "Analyser un appel d'offres",
            text: "Besoin, critères de sélection, exigences, délais, risques et pièces à fournir.",
            type: "appel_offres",
            demande: "appel_offres",
          },
          {
            title: "Points de vigilance d'un devis",
            text: "Engagements, pénalités et clauses à surveiller avant signature.",
            type: "devis",
            demande: "vigilance",
          },
        ]}
      />
      <p className="mt-6 text-sm text-muted-foreground">
        Bientôt : comparer plusieurs devis à la fois (mutuelle, décennale, travaux).
      </p>
    </AppShell>
  );
}
