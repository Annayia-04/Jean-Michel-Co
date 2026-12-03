import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tplDelete, tplForFill, tplList } from "@/functions/templates";
import { fillTemplate } from "@/lib/templates";
import { docxBlob } from "@/lib/word-export";

// Nouveau contrat à partir d'un modèle : formulaire des champs, aperçu, export Word.
// Aucune IA : le texte du modèle est rempli sur cette machine.

export const Route = createFileRoute("/contrats_/nouveau")({
  validateSearch: (s: Record<string, unknown>): { modele?: string } =>
    typeof s["modele"] === "string" && /^[0-9a-f-]{36}$/i.test(s["modele"])
      ? { modele: s["modele"] }
      : {},
  loader: () => tplList(),
  component: NewContractPage,
});

function NewContractPage() {
  const templates = Route.useLoaderData();
  const { modele } = Route.useSearch();
  const { orgName } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const [current, setCurrent] = useState<{
    id: string;
    name: string;
    body: string;
    fields: string[];
  } | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");

  useEffect(() => {
    if (!modele) {
      setCurrent(null);
      return;
    }
    tplForFill({ data: { id: modele } })
      .then((t) => {
        setCurrent({ id: modele, ...t });
        setValues(Object.fromEntries(t.fields.map((f) => [f, ""])));
        setTitle(t.name);
      })
      .catch((e: unknown) =>
        toast.error(e instanceof Error && e.message ? e.message : "Modèle illisible."),
      );
  }, [modele]);

  const filled = useMemo(
    () => (current ? fillTemplate(current.body, values) : ""),
    [current, values],
  );
  const missing = current ? current.fields.filter((f) => !values[f]?.trim()).length : 0;

  async function download() {
    if (!current) return;
    try {
      const blob = await docxBlob(filled, { title: title || current.name, organisation: orgName });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(title || current.name).replace(/[\\/:*?"<>|]/g, "-")}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast.success("Contrat Word téléchargé.");
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Création du document impossible.");
    }
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`Supprimer le modèle « ${name} » ?`)) return;
    await tplDelete({ data: { id } });
    toast.success("Modèle supprimé.");
    await navigate({ to: "/contrats/nouveau", search: {} });
    await router.invalidate();
  }

  return (
    <AppShell>
      <Link to="/contrats" className="text-sm text-muted-foreground hover:text-foreground">
        ← Contrats
      </Link>
      <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
        Nouveau contrat depuis un modèle
      </h1>

      {templates.length === 0 ? (
        <p className="mt-4 max-w-2xl text-muted-foreground">
          Aucun modèle pour l'instant. Dans{" "}
          <Link
            to="/documents"
            search={{ dossier: "contrat_travail" }}
            className="text-primary hover:underline"
          >
            Documents
          </Link>
          , choisissez un contrat de travail puis « Créer un modèle ».
        </p>
      ) : (
        <ul className="mt-6 flex flex-wrap gap-2">
          {templates.map((t) => (
            <li key={t.id} className="flex items-center gap-1">
              <Link
                to="/contrats/nouveau"
                search={{ modele: t.id }}
                aria-current={modele === t.id ? "page" : undefined}
                className={`rounded-full border px-3 py-1 text-sm ${modele === t.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-secondary"}`}
              >
                {t.name} · {t.fields} champ{t.fields > 1 ? "s" : ""}
              </Link>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void remove(t.id, t.name)}
                aria-label={`Supprimer le modèle ${t.name}`}
              >
                ✕
              </Button>
            </li>
          ))}
        </ul>
      )}

      {templates.length > 0 && !current && (
        <p className="mt-4 text-sm text-muted-foreground">Choisissez un modèle.</p>
      )}

      {current && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <section className="rounded-lg border border-border bg-card p-6">
            <label className="block text-sm font-medium" htmlFor="doc-title">
              Titre du document
            </label>
            <Input
              id="doc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1"
            />
            <h2 className="mt-6 text-sm font-semibold">
              Informations du nouveau contrat{missing > 0 ? ` (${missing} à remplir)` : ""}
            </h2>
            <div className="mt-2 flex flex-col gap-3">
              {current.fields.map((f, i) => (
                <div key={f}>
                  <label className="block text-sm" htmlFor={`f-${i}`}>
                    {f}
                  </label>
                  <Input
                    id={`f-${i}`}
                    value={values[f] ?? ""}
                    onChange={(e) => setValues({ ...values, [f]: e.target.value })}
                    className="mt-1"
                  />
                </div>
              ))}
            </div>
            <Button className="mt-6" onClick={() => void download()}>
              Télécharger le Word
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">
              Un champ laissé vide devient « ________ » à compléter à la main. Faites relire le
              contrat avant signature.
            </p>
          </section>
          <section className="rounded-lg border border-border bg-card p-6">
            <h2 className="font-display text-lg font-semibold">Aperçu</h2>
            <div className="mt-3 max-h-[48rem] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-4 text-sm">
              {filled}
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
