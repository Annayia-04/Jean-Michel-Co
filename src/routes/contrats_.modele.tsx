import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tplCreate, tplSource } from "@/functions/templates";
import type { Kind } from "@/lib/pseudonymize";
import { KIND_LABELS } from "@/lib/sas";
import { DEFAULT_FIELD_NAMES, VARIABLE_KINDS } from "@/lib/templates";

// Création d'un modèle de contrat à partir d'un contrat stocké : chaque donnée de l'ancien salarié
// devient un champ à remplir ; les données de l'employeur restent fixes.

export const Route = createFileRoute("/contrats_/modele")({
  validateSearch: (s: Record<string, unknown>): { document: string } => ({
    document: typeof s["document"] === "string" ? s["document"] : "",
  }),
  loaderDeps: ({ search }) => ({ document: search.document }),
  loader: ({ deps }) =>
    /^[0-9a-f-]{36}$/i.test(deps.document)
      ? tplSource({ data: { documentId: deps.document } })
      : null,
  component: TemplateCreatePage,
});

type Row = { label: string; kind: Kind; value: string; variable: boolean; field: string };

function TemplateCreatePage() {
  const source = Route.useLoaderData();
  const { document: documentId } = Route.useSearch();
  const navigate = useNavigate();
  const [name, setName] = useState("Contrat de travail");
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => {
    if (!source) return [];
    // Une ligne par étiquette (la variante « nom seul » suit son étiquette).
    const byBase = new Map<string, Row>();
    const used = new Map<string, number>();
    for (const l of source.labels) {
      const base = l.label.replace(/_NOM$/, "");
      if (byBase.has(base) && !l.label.endsWith("_NOM")) byBase.get(base)!.value = l.value;
      if (byBase.has(base)) continue;
      const defaultName = DEFAULT_FIELD_NAMES[l.kind] ?? KIND_LABELS[l.kind];
      const n = (used.get(defaultName) ?? 0) + 1;
      used.set(defaultName, n);
      byBase.set(base, {
        label: base,
        kind: l.kind,
        value: l.value,
        variable: VARIABLE_KINDS.has(l.kind),
        field: n > 1 ? `${defaultName} (${n})` : defaultName,
      });
    }
    return [...byBase.values()];
  });
  const [passages, setPassages] = useState<{ text: string; field: string }[]>([]);
  const [newText, setNewText] = useState("");
  const [newField, setNewField] = useState("");

  const preview = useMemo(() => {
    if (!source) return "";
    let body = source.labeledText;
    for (const r of rows) {
      const re = new RegExp(`\\[\\s*${r.label}(?:_NOM)?\\s*\\]`, "g");
      body = body.replace(re, r.variable ? `{{${r.field}}}` : r.value);
    }
    for (const p of passages) body = body.split(p.text).join(`{{${p.field}}}`);
    return body;
  }, [source, rows, passages]);

  if (!source) {
    return (
      <AppShell>
        <h1 className="font-display text-4xl font-semibold tracking-tight">
          Créer un modèle de contrat
        </h1>
        <p className="mt-4 text-muted-foreground">
          Choisissez d'abord un contrat dans{" "}
          <Link
            to="/documents"
            search={{ dossier: "contrat_travail" }}
            className="text-primary hover:underline"
          >
            Documents
          </Link>
          , puis « Créer un modèle ».
        </p>
      </AppShell>
    );
  }

  function addPassage() {
    const text = newText.trim();
    const field = newField.trim();
    if (text.length < 2 || !field) return;
    if (!source!.labeledText.includes(text)) {
      toast.error("Ce passage ne figure pas tel quel dans le contrat : copiez-le depuis l'aperçu.");
      return;
    }
    setPassages([...passages, { text, field }]);
    setNewText("");
    setNewField("");
  }

  async function save() {
    setBusy(true);
    try {
      const { id } = await tplCreate({
        data: {
          documentId,
          name,
          variables: rows
            .filter((r) => r.variable)
            .map((r) => ({ label: r.label, field: r.field })),
          passages,
        },
      });
      toast.success("Modèle enregistré.");
      await navigate({ to: "/contrats/nouveau", search: { modele: id } });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <Link to="/contrats" className="text-sm text-muted-foreground hover:text-foreground">
        ← Contrats
      </Link>
      <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
        Créer un modèle de contrat
      </h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        À partir de « {source.fileName} ». Cochez les données qui changent à chaque nouveau contrat
        : elles deviennent des champs à remplir, et l'ancien salarié disparaît du modèle. Les
        données non cochées (l'employeur) restent fixes.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col gap-6">
          <section className="rounded-lg border border-border bg-card p-6">
            <label className="block text-sm font-medium" htmlFor="tpl-name">
              Nom du modèle
            </label>
            <Input
              id="tpl-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1"
            />

            <h2 className="mt-6 text-sm font-semibold">Données repérées dans le contrat</h2>
            <ul className="mt-2 divide-y divide-border rounded-md border border-border">
              {rows.map((r, i) => (
                <li key={r.label} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    id={`var-${r.label}`}
                    checked={r.variable}
                    onChange={(e) =>
                      setRows(
                        rows.map((x, j) => (j === i ? { ...x, variable: e.target.checked } : x)),
                      )
                    }
                    className="size-4 accent-primary"
                  />
                  <label htmlFor={`var-${r.label}`} className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{r.value}</span>
                    <span className="text-xs text-muted-foreground">
                      {KIND_LABELS[r.kind]} · {r.variable ? "champ à remplir" : "reste fixe"}
                    </span>
                  </label>
                  {r.variable && (
                    <>
                      <label className="sr-only" htmlFor={`field-${r.label}`}>
                        Nom du champ pour {r.value}
                      </label>
                      <Input
                        id={`field-${r.label}`}
                        value={r.field}
                        onChange={(e) =>
                          setRows(
                            rows.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)),
                          )
                        }
                        className="h-8 w-56"
                      />
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-border bg-card p-6">
            <h2 className="text-sm font-semibold">Autres passages à transformer en champ</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Salaire, poste, date d'entrée… : copiez le passage exact depuis l'aperçu et donnez-lui
              un nom.
            </p>
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                addPassage();
              }}
            >
              <label className="sr-only" htmlFor="passage-text">
                Passage exact
              </label>
              <Input
                id="passage-text"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="Ex. : 2 150 €"
              />
              <div className="flex gap-2">
                <label className="sr-only" htmlFor="passage-field">
                  Nom du champ
                </label>
                <Input
                  id="passage-field"
                  value={newField}
                  onChange={(e) => setNewField(e.target.value)}
                  placeholder="Ex. : Salaire brut mensuel"
                />
                <Button type="submit" variant="secondary">
                  Ajouter
                </Button>
              </div>
            </form>
            {passages.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                {passages.map((p, i) => (
                  <li key={`${p.text}-${i}`} className="flex items-center gap-2">
                    <span className="flex-1">
                      « {p.text} » → <strong>{p.field}</strong>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPassages(passages.filter((_, j) => j !== i))}
                    >
                      Retirer
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <Button disabled={busy || !name.trim()} onClick={() => void save()}>
            Enregistrer le modèle
          </Button>
        </div>

        <section className="rounded-lg border border-border bg-card p-6">
          <h2 className="font-display text-lg font-semibold">Aperçu du modèle</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Les champs apparaissent entre doubles accolades : {"{{Nom du champ}}"}.
          </p>
          <div className="mt-3 max-h-[48rem] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-4 text-sm">
            {preview}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
