import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

// Coque à trois colonnes de la maquette V2 (WIREFRAMES_V2 § 0) :
// rail 104 px · feuille (le document) · commandes 432 px, gouttière de 20 px, tout à 20 px du bord.
// Mesuré dans la maquette à 1440 × 900 : rail [20, 40, 104, 438], feuille [144, 20, 824, 860],
// commandes [988, 20, 432, 860]. Une seule colonne défile : la feuille.

const SECTIONS = [
  { to: "/", icone: "⌂", libelle: "Accueil" },
  { to: "/anonymiser", icone: "◐", libelle: "Anonymiser" },
  { to: "/contrats", icone: "▤", libelle: "Contrats" },
  { to: "/devis", icone: "▦", libelle: "Devis" },
  { to: "/creer", icone: "✎", libelle: "Créer" },
  { to: "/dossiers", icone: "▥", libelle: "Dossiers" },
] as const;

/** Le rail seul : réutilisé par les pages qui n'ont pas de colonne de commandes. */
export function RailJm() {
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
    </nav>
  );
}

export function Coque({
  children,
  commandes,
  pastille = 0,
}: {
  children: ReactNode;
  commandes: ReactNode;
  // Nombre de documents rangés : la pastille (écran 15) est l'état réduit de la colonne de droite.
  pastille?: number;
}) {
  return (
    <div className="jm">
      <div className="jm-canvas">
        <RailJm />

        <main className="jm-bord">{children}</main>

        <aside className="jm-panneau" aria-label="Documents et assistant">
          {commandes}
        </aside>

        {pastille > 0 ? (
          <Link to="/dossiers" className="jm-pastilleflottante" aria-label={`${pastille} document${pastille > 1 ? "s" : ""} rangé${pastille > 1 ? "s" : ""}`}>
            <span aria-hidden="true">▤</span>
            {pastille}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
