import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { candidateStatusLabels } from "@/lib/candidate-types";
import { stageLabels, type CandidateStage } from "@/lib/pipeline";
import { roleLabels } from "@/lib/user-schema";

const nav = [
  { to: "/", label: "Accueil", adminOnly: false },
  { to: "/sas", label: "Sas IA", adminOnly: false },
  // Réception des CV, historique et corbeille sont des liens de la page RH.
  { to: "/rh", label: "RH", adminOnly: false },
  { to: "/contrats", label: "Contrats", adminOnly: false },
  { to: "/devis", label: "Devis", adminOnly: false },
  { to: "/documents", label: "Documents", adminOnly: false },
  { to: "/utilisateurs", label: "Utilisateurs", adminOnly: true },
  { to: "/parametres", label: "Paramètres", adminOnly: true },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, orgName } = useRouteContext({ from: "__root__" });
  const router = useRouter();
  const links = nav.filter((n) => !n.adminOnly || user?.role === "admin");

  async function signOut() {
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: "/connexion" });
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Aller au contenu
      </a>
      <header className="border-b border-border print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-5">
          <Link to="/" className="flex items-baseline gap-2 rounded-sm">
            <span className="font-display text-2xl font-semibold tracking-tight">Hackathon Oreegami</span>
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {orgName}
            </span>
          </Link>
          <nav aria-label="Navigation principale" className="order-last w-full lg:order-none lg:w-auto">
            <ul className="flex flex-wrap items-center gap-1">
              {links.map((n) => (
                <li key={n.to}>
                  <Link
                    to={n.to}
                    activeOptions={{ exact: n.to === "/" }}
                    className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:text-foreground"
                  >
                    {n.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex items-center gap-3">
            <span className="hidden text-right text-sm leading-tight md:block">
              <Link to="/mon-compte" className="block font-medium hover:underline">
                {user?.name ?? orgName}
              </Link>
              <span className="text-muted-foreground">
                {user ? `${roleLabels[user.role]} · ` : ""}
                <button type="button" onClick={signOut} className="hover:text-foreground hover:underline">
                  Se déconnecter
                </button>
              </span>
            </span>
            <Link
              to="/mon-compte"
              aria-label="Mon compte"
              className="grid h-9 w-9 place-items-center rounded-full bg-accent font-display text-accent-foreground"
            >
              {(user?.name ?? orgName).charAt(0).toUpperCase()}
            </Link>
            <button type="button" onClick={signOut} className="text-sm text-muted-foreground hover:text-foreground md:hidden">
              Déconnexion
            </button>
          </div>
        </div>
      </header>
      <main id="contenu" className="mx-auto max-w-6xl px-6 py-10">
        {children}
      </main>
      <footer className="mx-auto max-w-6xl border-t border-border px-6 py-6 text-sm text-muted-foreground print:hidden">
        Les CV sont anonymisés avant toute analyse. Le score est une aide : la décision revient
        toujours à une personne.
      </footer>
    </div>
  );
}

export function ScoreBadge({ score, size = "md" }: { score: number; size?: "md" | "lg" }) {
  const tone = score >= 80 ? "bg-success/15 text-success" : score >= 70 ? "bg-warning/20 text-warning-foreground" : "bg-muted text-muted-foreground";
  return (
    <span
      className={`inline-flex items-baseline gap-0.5 rounded-md font-display font-semibold tabular-nums ${tone} ${size === "lg" ? "px-3 py-1.5 text-3xl" : "px-2 py-0.5 text-lg"}`}
      aria-label={`Score ${score} sur 100`}
    >
      {score}
      <span className="text-xs font-normal opacity-70">/100</span>
    </span>
  );
}

const stageTones: Record<CandidateStage, string> = {
  a_traiter: "bg-secondary text-foreground",
  contacte: "bg-accent text-accent-foreground",
  entretien: "bg-warning/20 text-warning-foreground",
  retenu: "bg-success/15 text-success",
  embauche: "bg-success text-primary-foreground",
  refuse: "bg-muted text-muted-foreground line-through",
};

export function StageBadge({ stage }: { stage: CandidateStage }) {
  return (
    <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${stageTones[stage]}`}>
      {stageLabels[stage]}
    </span>
  );
}

export function StatusBadge({ status }: { status: keyof typeof candidateStatusLabels }) {
  const tone =
    status === "analyse"
      ? "bg-success/15 text-success"
      : status === "a_relire"
        ? "bg-accent text-accent-foreground"
        : status === "en_analyse"
          ? "bg-secondary text-foreground"
          : "bg-destructive/10 text-destructive";
  return (
    <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${tone}`}>
      {candidateStatusLabels[status]}
    </span>
  );
}

export function FlagChip({ kind, label }: { kind: "positif" | "attention"; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        kind === "positif" ? "border-success/30 bg-success/10 text-success" : "border-warning/40 bg-warning/15 text-warning-foreground"
      }`}
    >
      <span aria-hidden>{kind === "positif" ? "▲" : "⚑"}</span>
      <span className="sr-only">{kind === "positif" ? "Point fort :" : "Attention :"}</span>
      {label}
    </span>
  );
}
