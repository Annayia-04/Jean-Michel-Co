import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ActionCards } from "@/components/ActionCards";
import { AppShell } from "@/components/AppShell";

export const Route = createFileRoute("/contrats")({
  head: () => ({
    meta: [{ name: "description", content: "Contrats de travail et avenants : analyse et rédaction avec l'IA, sans exposer les salariés." }],
  }),
  component: ContratsPage,
});

function ContratsPage() {
  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">Contrats</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Déposez un contrat existant : les noms, adresses, numéros et l'employeur sont remplacés par des étiquettes
        avant l'envoi à l'IA, puis restaurés dans sa réponse.
      </p>
      <section className="mt-8 rounded-lg border border-primary/40 bg-primary/5 p-6">
        <h2 className="font-display text-2xl font-semibold">Modèles de contrat</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Générez un nouveau contrat en remplissant un formulaire, à partir d'un modèle fabriqué une fois pour toutes
          depuis un contrat existant (ses données de salarié sont retirées). Aucune IA ni copie de l'ancien contrat.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button asChild>
            <Link to="/contrats/nouveau">Nouveau contrat depuis un modèle</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/documents" search={{ dossier: "contrat_travail" }}>Créer un modèle depuis un contrat stocké</Link>
          </Button>
        </div>
      </section>
      <h2 className="mt-10 font-display text-2xl font-semibold">Avec l'IA</h2>
      <ActionCards
        actions={[
          {
            title: "Préparer un avenant de passage en CDI",
            text: "À partir du contrat en cours : l'IA rédige l'avenant et liste les informations à compléter.",
            type: "contrat_travail",
            demande: "avenant_cdi",
          },
          {
            title: "Préparer un contrat pour un nouveau salarié",
            text: "Un ancien contrat devient un modèle : les données de l'ancien salarié sont retirées, les clauses à revoir signalées.",
            type: "contrat_travail",
            demande: "dupliquer_contrat",
            badge: "Export Word à venir",
          },
          {
            title: "Points de vigilance d'un contrat",
            text: "Clauses risquées ou illégales, obligations, délais : classés du plus important au moins important.",
            type: "contrat_travail",
            demande: "vigilance",
          },
          {
            title: "Résumer un contrat",
            text: "Objet, parties, engagements, montants et dates clés en dix lignes.",
            type: "contrat_travail",
            demande: "resume",
          },
        ]}
      />
    </AppShell>
  );
}
