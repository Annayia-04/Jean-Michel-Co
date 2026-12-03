import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { ESPACE_RH_ACTIF } from "@/lib/fonctions-coupees";
import { candidateStatusLabels } from "@/lib/candidate-types";
import { stageLabels, type CandidateStage } from "@/lib/pipeline";
import { definirModeSession } from "@/functions/auth";
import { COURRIEL_DU_POSTE } from "@/lib/poste";
import { roleLabels } from "@/lib/user-schema";

const nav = [
  { to: "/", label: "Accueil", icone: "⌂", adminOnly: false },
  { to: "/assistant", label: "Assistant", icone: "✦", adminOnly: false },
  { to: "/anonymiser", label: "Pseudonymiser", icone: "◐", adminOnly: false },
  { to: "/rh", label: "RH", icone: "◇", adminOnly: false },
  { to: "/contrats", label: "Contrats", icone: "▤", adminOnly: false },
  { to: "/devis", label: "Devis", icone: "▦", adminOnly: false },
  { to: "/creer", label: "Créer", icone: "✎", adminOnly: false },
  { to: "/dossiers", label: "Dossiers", icone: "▥", adminOnly: false },
  { to: "/utilisateurs", label: "Comptes", icone: "◍", adminOnly: true },
  { to: "/parametres", label: "Réglages", icone: "⚙", adminOnly: true },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, orgName } = useRouteContext({ from: "__root__" });
  const router = useRouter();
  const links = nav.filter(
    (n) => (!n.adminOnly || user?.role === "admin") && (ESPACE_RH_ACTIF || n.to !== "/rh"),
  );
  // Application de bureau : le compte du poste, sans mot de passe.
  const surUnPoste = user?.email === COURRIEL_DU_POSTE;

  // Sur un poste, « changer de compte » quitte la session de la machine pour une vraie
  // connexion : sans ce basculement, la requête suivante rouvrirait la session du poste.
  async function signOut() {
    if (surUnPoste) await definirModeSession({ data: { mode: "compte" } });
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: "/connexion" });
  }

  return (
    <div className="jm">
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Aller au contenu
      </a>
      <div className="jm-canvas jm-canvas--simple">
        <nav className="jm-rail" aria-label="Sections">
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: n.to === "/" }}
              className="jm-nav"
              data-actif="false"
            >
              <span className="jm-nav__i" aria-hidden="true">
                {n.icone}
              </span>
              <span className="jm-nav__t">{n.label}</span>
            </Link>
          ))}
        </nav>

        <main id="contenu" className="jm-bord">
          <div className="jm-entete">
            <p className="jm-entete__marque">
              <span aria-hidden="true">✦</span> Jean Michel
            </p>
            <div className="jm-entete__compte">
              <Link to="/mon-compte" className="jm-entete__nom">
                {user?.name ?? orgName}
              </Link>
              <span className="jm-entete__role">{user ? roleLabels[user.role] : null}</span>
              <button type="button" onClick={signOut} className="jm-entete__sortie">
                {surUnPoste ? "Changer de compte" : "Se déconnecter"}
              </button>
            </div>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

export function ScoreBadge({ score, size = "md" }: { score: number; size?: "md" | "lg" }) {
  const tone =
    score >= 80
      ? "bg-success/15 text-success"
      : score >= 70
        ? "bg-warning/20 text-warning-foreground"
        : "bg-muted text-muted-foreground";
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
    <span
      className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${stageTones[stage]}`}
    >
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
        kind === "positif"
          ? "border-success/30 bg-success/10 text-success"
          : "border-warning/40 bg-warning/15 text-warning-foreground"
      }`}
    >
      <span aria-hidden>{kind === "positif" ? "▲" : "⚑"}</span>
      <span className="sr-only">{kind === "positif" ? "Point fort :" : "Attention :"}</span>
      {label}
    </span>
  );
}
