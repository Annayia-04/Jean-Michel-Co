import type { ReactNode } from "react";
import { RailJm } from "./Coque";

// Gabarit « page de liste » (ECRANS_NON_DESSINES.md § 3) : une seule composition pour Devis,
// Historique et Mon compte. Rail à gauche, feuille qui prend la place du panneau, en-tête à deux
// colonnes, puis le contenu. Aucune invention : les mesures viennent du document de Steve.
export function PageListe({
  titre,
  sous,
  action,
  children,
}: {
  titre: string;
  sous: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="jm">
      <div className="jm-canvas jm-canvas--simple">
        <RailJm />
        <main className="jm-bord">
          <div className="jm-page__tete">
            <div>
              <h1 className="jm-page__titre">{titre}</h1>
              <p className="jm-page__sous">{sous}</p>
            </div>
            {action ? <div className="jm-page__action">{action}</div> : null}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

/** Tableau du gabarit : en-tête mono, lignes de 56 px, filet bas, survol. */
export function TableauListe({
  colonnes,
  vide,
  children,
}: {
  colonnes: string[];
  vide: ReactNode;
  children: ReactNode;
}) {
  const lignes = Array.isArray(children) ? children.filter(Boolean) : children;
  const estVide = Array.isArray(lignes) ? lignes.length === 0 : !lignes;
  if (estVide) return <div className="jm-liste__vide">{vide}</div>;
  return (
    <table className="jm-tableau">
      <thead>
        <tr>
          {colonnes.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
