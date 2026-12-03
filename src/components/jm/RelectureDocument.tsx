import { useState, type ReactNode, type RefObject } from "react";
import { ZonePreuve } from "@/components/jm/ZonePreuve";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { REVIEW_TARGET_S, duration, type Relecture } from "@/hooks/use-relecture";
import type { Kind } from "@/lib/pseudonymize";
import { DOC_TYPES, KIND_LABELS, KIND_ORDER, MANUAL_KINDS, type DocType } from "@/lib/sas";

// Écran de relecture partagé par le Sas et l'assistant (état : useRelecture).
export function RelectureDocument({
  r,
  headingRef,
  position,
  children,
}: {
  r: Relecture;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  // « Document 2 sur 5 » quand plusieurs fichiers ont été déposés ensemble.
  position?: { index: number; total: number };
  // Boutons de suite (valider, enregistrer, joindre, abandonner), sous le contrôle de fuite.
  children: ReactNode;
}) {
  const [newTerm, setNewTerm] = useState("");
  const [newKind, setNewKind] = useState<Kind>("PERSONNE");
  const preview = r.preview;
  if (!preview) return null;
  const groupeChoisi = preview.groups.find((g) => g.label === r.preuve) ?? preview.groups[0];

  return (
    <section aria-labelledby="relecture-title" className="jm-verif">
      <div className="jm-carte">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id="relecture-title"
              ref={headingRef}
              tabIndex={-1}
              className="jm-fiche__titre focus:outline-none"
            >
              Vérifiez ce qui sera masqué
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {position && position.total > 1
                ? `Document ${position.index} sur ${position.total} · `
                : ""}
              {preview.fileName}
            </p>
          </div>
          <p
            className={`rounded-md px-3 py-1 font-mono text-sm ${r.elapsed <= REVIEW_TARGET_S ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}
            aria-label={`Temps de relecture : ${duration(r.elapsed)}`}
          >
            ⏱ {duration(r.elapsed)}
          </p>
        </div>

        <label className="mt-4 block text-sm font-medium" htmlFor="doc-type">
          Type de document
        </label>
        <select
          id="doc-type"
          value={r.docType}
          onChange={(e) => void r.refresh({ docType: e.target.value as DocType })}
          className="mt-1 flex h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {Object.entries(DOC_TYPES).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>

        {preview.duplicate && (
          <p
            role="status"
            className="mt-4 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900"
          >
            Attention :{" "}
            {preview.duplicate.count > 1
              ? `${preview.duplicate.count} documents portent`
              : "un document porte"}{" "}
            déjà ce nom dans « Documents » (le plus récent enregistré le{" "}
            {new Date(preview.duplicate.lastAt).toLocaleString("fr-FR", {
              dateStyle: "short",
              timeStyle: "short",
            })}
            ). Valider en créera un exemplaire de plus. S'il s'agit du même document, abandonnez et
            utilisez celui déjà enregistré.
          </p>
        )}
        {preview.ocr && (
          <p className="mt-4 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900">
            Document scanné : son texte a été lu par reconnaissance de caractères, sur cet
            ordinateur. Une lettre mal lue peut faire échapper un nom au masquage : regardez la
            liste avec attention.
            {preview.truncated && " Seules les 15 premières pages ont été lues."}
          </p>
        )}
        {preview.author && (
          <p className="mt-4 rounded-md bg-secondary px-3 py-2 text-sm">
            Auteur indiqué dans les propriétés du fichier : <strong>{preview.author}</strong>. Il
            est recherché et masqué dans le texte ; seul le texte part vers l'IA, jamais le fichier.
          </p>
        )}

        <ZonePreuve groupe={groupeChoisi} nombre={preview.groups.length} />

        <details className="mt-6 rounded-md border border-border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
            Voir le texte qui sera envoyé
          </summary>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap border-t border-border p-3 text-xs">
            {preview.labeledText}
          </pre>
        </details>
      </div>

      <aside className="jm-verif__cote">
        <div className="jm-carte">
          <h3 className="jm-carte__titre">Ce qui sera masqué</h3>
          <p className="mt-4 text-sm text-muted-foreground">
            Décochez un élément masqué à tort. Chaque étiquette remplace toujours la même personne
            ou entreprise.
          </p>
          {KIND_ORDER.filter((k) => preview.groups.some((g) => g.kind === k)).map((kind) => (
            <fieldset key={kind} className="mt-4">
              <legend className="text-sm font-semibold">{KIND_LABELS[kind]}</legend>
              <ul className="mt-1 divide-y divide-border rounded-md border border-border">
                {preview.groups
                  .filter((g) => g.kind === kind)
                  .map((g) => (
                    <li
                      key={g.label}
                      onClick={() => r.setPreuve(g.label)}
                      data-choisi={groupeChoisi?.label === g.label}
                      className="jm-decision"
                    >
                      <input
                        type="checkbox"
                        id={`g-${g.label}`}
                        checked
                        onChange={() => r.toggleGroup(g.originals, false)}
                        className="size-4 accent-primary"
                      />
                      <label
                        htmlFor={`g-${g.label}`}
                        className="flex flex-1 flex-wrap items-baseline gap-x-3"
                      >
                        <span className="font-medium">{g.originals.join(" / ")}</span>
                        <span className="font-mono text-xs text-muted-foreground">[{g.label}]</span>
                      </label>
                      <span className="text-xs text-muted-foreground">×{g.count}</span>
                    </li>
                  ))}
              </ul>
            </fieldset>
          ))}
          {r.keep.length > 0 && (
            <div className="mt-4 text-sm">
              <p className="font-semibold">Laissés en clair</p>
              <ul className="mt-1 flex flex-wrap gap-2">
                {r.keep.map((k) => (
                  <li key={k}>
                    <button
                      type="button"
                      onClick={() => r.toggleGroup([k], true)}
                      className="rounded-full border border-border px-3 py-0.5 hover:bg-secondary"
                      aria-label={`Masquer à nouveau ${k}`}
                    >
                      {k} ↺
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="jm-carte">
          <h3 className="jm-carte__titre">Un oubli ?</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Le terme sera masqué ici et dans tous vos documents suivants.
          </p>
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              r.addTerm(newTerm, newKind);
              setNewTerm("");
            }}
          >
            <label className="sr-only" htmlFor="new-term">
              Terme à masquer
            </label>
            <Input
              id="new-term"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder="Nom, entreprise, référence…"
            />
            <div className="flex gap-2">
              <label className="sr-only" htmlFor="new-kind">
                Type
              </label>
              <select
                id="new-kind"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as Kind)}
                className="h-9 flex-1 rounded-md border border-input bg-transparent px-2 text-sm"
              >
                {MANUAL_KINDS.map((m) => (
                  <option key={m.kind} value={m.kind}>
                    {m.label}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="secondary">
                Masquer
              </Button>
            </div>
          </form>
        </div>

        <div className="jm-carte">
          <h3 className="jm-carte__titre">Mots à vérifier</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Mots avec une majuscule qui n'ont pas été masqués. Un nom de personne ou d'entreprise ?
            Masquez-le. Sinon, confirmez qu'il n'est pas confidentiel : la validation attend que
            chaque mot soit traité.
          </p>
          {r.suspects.length === 0 ? (
            <p className="mt-3 text-sm">Aucun mot suspect.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {r.suspects.map((w) => (
                <li key={w} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="flex-1 font-medium">{w}</span>
                  <Button size="sm" variant="outline" onClick={() => r.addTerm(w, "PERSONNE")}>
                    Personne
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => r.addTerm(w, "ENTREPRISE")}>
                    Entreprise
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => r.dismiss(w)}
                    aria-label={`${w} n'est pas confidentiel, il peut rester visible`}
                  >
                    Pas confidentiel
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="jm-carte">
          {preview.leaks.length > 0 && (
            <p
              role="alert"
              className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              Encore visible dans le texte : {preview.leaks.join(", ")}. Masquez-le avant de
              continuer.
            </p>
          )}
          {children}
        </div>
      </aside>
    </section>
  );
}
