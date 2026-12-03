import { Link, useRouteContext } from "@tanstack/react-router";
import { ESPACE_RH_ACTIF } from "@/lib/fonctions-coupees";
import type { ReactNode } from "react";
import { Visite } from "./Visite";

// Coque à trois colonnes de la maquette V2 (WIREFRAMES_V2 § 0) :
// rail 104 px · feuille (le document) · commandes 432 px, gouttière de 20 px, tout à 20 px du bord.
// Mesuré dans la maquette à 1440 × 900 : rail [20, 40, 104, 438], feuille [144, 20, 824, 860],
// commandes [988, 20, 432, 860]. Une seule colonne défile : la feuille.

const SECTIONS = [
  { to: "/", icone: "⌂", libelle: "Accueil" },
  { to: "/assistant", icone: "✦", libelle: "Assistant" },
  { to: "/anonymiser", icone: "◐", libelle: "Pseudonymiser" },
  { to: "/contrats", icone: "▤", libelle: "Contrats" },
  { to: "/devis", icone: "▦", libelle: "Devis" },
  { to: "/creer", icone: "✎", libelle: "Créer" },
  { to: "/dossiers", icone: "▥", libelle: "Dossiers" },
] as const;

// Entrées hors maquette : l'espace RH (ATS d'origine) et l'administration. Elles existent bel et
// bien — les supprimer rendrait les réglages inaccessibles — mais elles sont séparées et nommées,
// pour que la moitié repeinté ne passe pas pour un oubli (Steve, ECRANS_NON_DESSINES § 4).
const SECTIONS_RH = [
  // Espace RH masqué (lot L4) : seule l'entrée « Historique » reste.
  ...(ESPACE_RH_ACTIF ? ([{ to: "/rh", icone: "◇", libelle: "RH" }] as const) : []),
  { to: "/historique", icone: "☰", libelle: "Historique" },
] as const;
const SECTIONS_COMPTE = [{ to: "/mon-compte", icone: "◑", libelle: "Mon compte" }] as const;
const SECTIONS_ADMIN = [
  { to: "/utilisateurs", icone: "◍", libelle: "Comptes" },
  { to: "/parametres", icone: "⚙", libelle: "Réglages" },
] as const;

/** Le rail seul : réutilisé par les pages qui n'ont pas de colonne de commandes. */
export function RailJm() {
  const { user } = useRouteContext({ from: "__root__" });
  const admin = user?.role === "admin";

  return (
    <nav className="jm-rail" aria-label="Sections">
      {SECTIONS.map((section) => (
        <Link
          key={section.to}
          to={section.to}
          activeOptions={{ exact: section.to === "/" }}
          className="jm-nav"
          data-actif="false"
        >
          <span className="jm-nav__i" aria-hidden="true">
            {section.icone}
          </span>
          <span className="jm-nav__t">{section.libelle}</span>
        </Link>
      ))}

      <span className="jm-rail__filet" aria-hidden="true" />
      <p className="jm-rail__groupe">RH</p>
      {SECTIONS_RH.map((section) => (
        <Link key={section.to} to={section.to} className="jm-nav" data-actif="false">
          <span className="jm-nav__i" aria-hidden="true">
            {section.icone}
          </span>
          <span className="jm-nav__t">{section.libelle}</span>
        </Link>
      ))}

      <span className="jm-rail__filet" aria-hidden="true" />
      <p className="jm-rail__groupe">Compte</p>
      {SECTIONS_COMPTE.map((section) => (
        <Link key={section.to} to={section.to} className="jm-nav" data-actif="false">
          <span className="jm-nav__i" aria-hidden="true">
            {section.icone}
          </span>
          <span className="jm-nav__t">{section.libelle}</span>
        </Link>
      ))}

      {admin ? (
        <>
          <span className="jm-rail__filet" aria-hidden="true" />
          <p className="jm-rail__groupe">Administration</p>
          {SECTIONS_ADMIN.map((section) => (
            <Link key={section.to} to={section.to} className="jm-nav" data-actif="false">
              <span className="jm-nav__i" aria-hidden="true">
                {section.icone}
              </span>
              <span className="jm-nav__t">{section.libelle}</span>
            </Link>
          ))}
        </>
      ) : null}
    </nav>
  );
}

export function Coque({
  children,
  commandes,
  pastille = 0,
}: {
  children: ReactNode;
  // Sans colonne de droite (assistant) : la feuille prend toute la largeur.
  commandes?: ReactNode;
  // Nombre de documents rangés : la pastille (écran 15) est l'état réduit de la colonne de droite.
  pastille?: number;
}) {
  return (
    <div className="jm">
      <div className={commandes ? "jm-canvas" : "jm-canvas jm-canvas--large"}>
        <RailJm />

        <main className="jm-bord">{children}</main>

        {commandes ? (
          <aside className="jm-panneau" aria-label="Documents et assistant">
            {commandes}
          </aside>
        ) : null}

        {pastille > 0 ? (
          <Link
            to="/dossiers"
            className="jm-pastilleflottante"
            aria-label={`${pastille} document${pastille > 1 ? "s" : ""} rangé${pastille > 1 ? "s" : ""}`}
          >
            <span aria-hidden="true">▤</span>
            {pastille}
          </Link>
        ) : null}
      </div>

      {/* La visite guidée n'apparaît qu'une fois l'accueil passé, ici dans la coque de travail :
          elle explique le dépôt, la relecture et la remise des noms — pas l'accueil. Elle se montre
          une seule fois par navigateur (clé `jm:visite-vue` dans son propre module). */}
      <Visite />
    </div>
  );
}
