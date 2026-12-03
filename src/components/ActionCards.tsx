import { Link } from "@tanstack/react-router";
import type { DocType } from "@/lib/sas";

// Cartes d'action des espaces Contrats et Devis : chacune ouvre le Sas réglé sur le bon type de
// document et la bonne demande.
export type Action = {
  title: string;
  text: string;
  type: DocType;
  demande: string;
  badge?: string;
};

export function ActionCards({ actions }: { actions: Action[] }) {
  return (
    <ul className="mt-8 grid gap-6 md:grid-cols-2">
      {actions.map((a) => (
        <li key={a.demande + a.type}>
          <Link
            to="/sas"
            search={{ type: a.type, demande: a.demande }}
            className="flex h-full flex-col rounded-lg border border-border bg-card p-6 transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="font-display text-xl font-semibold">{a.title}</span>
            <span className="mt-2 text-sm text-muted-foreground">{a.text}</span>
            {a.badge && (
              <span className="mt-3 self-start rounded-full bg-secondary px-2 py-0.5 text-xs">
                {a.badge}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
