import { createFileRoute, Link } from "@tanstack/react-router";
import { FileSignature, Receipt, ShieldCheck, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";

// Accueil après connexion : quatre portes d'entrée. Le recrutement (espace RH) n'en est qu'une.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ name: "description", content: "Choisissez un espace : Sas IA, RH, contrats ou devis." }],
  }),
  component: HomePage,
});

const SPACES = [
  {
    to: "/sas",
    title: "Sas IA",
    text: "Confiez n'importe quel document à l'IA sans lui donner de noms : étiquetage, vérification, puis vrais noms restaurés dans la réponse.",
    Icon: ShieldCheck,
  },
  {
    to: "/rh",
    title: "RH",
    text: "Campagnes de recrutement, réception et tri des CV anonymisés, préparation des entretiens.",
    Icon: Users,
  },
  {
    to: "/contrats",
    title: "Contrats",
    text: "Points de vigilance d'un contrat, avenant de passage en CDI, nouveau contrat à partir d'un ancien.",
    Icon: FileSignature,
  },
  {
    to: "/devis",
    title: "Devis",
    text: "Analyse d'un devis ou d'un appel d'offres confidentiel, sans révéler vos clients ni vos fournisseurs.",
    Icon: Receipt,
  },
] as const;

function HomePage() {
  const { user, orgName } = Route.useRouteContext();
  const first = user?.name?.split(" ")[0];
  return (
    <AppShell>
      <p className="mb-3 text-sm font-medium uppercase tracking-[0.18em] text-primary">{orgName}</p>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
        {first ? `Bonjour ${first}, ` : ""}que voulez-vous faire ?
      </h1>
      <ul className="mt-10 grid gap-6 sm:grid-cols-2">
        {SPACES.map(({ to, title, text, Icon }) => (
          <li key={to}>
            <Link
              to={to}
              className="group flex h-full flex-col rounded-lg border border-border bg-card p-6 transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon aria-hidden className="size-8 text-primary" />
              <span className="mt-4 font-display text-2xl font-semibold group-hover:text-primary">{title}</span>
              <span className="mt-2 text-sm text-muted-foreground">{text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
