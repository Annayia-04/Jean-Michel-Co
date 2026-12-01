import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { FileImage, FileText, Folder, FolderOpen } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { SimpleMarkdown } from "@/components/SimpleMarkdown";
import { sasAnswers, sasListStored, sasMoveStored, sasTrashStored } from "@/functions/sas";
import { DOC_TYPES, FOLDER_LABELS, type DocType } from "@/lib/sas";

// Explorateur des documents stockés depuis le Sas : un dossier par type de document détecté
// (ou corrigé à la main), à la manière de l'explorateur de fichiers de Windows.

type Search = { dossier?: DocType };

export const Route = createFileRoute("/documents")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search["dossier"] === "string" && search["dossier"] in DOC_TYPES
      ? { dossier: search["dossier"] as DocType }
      : {},
  head: () => ({
    meta: [{ name: "description", content: "Documents stockés, rangés par catégorie." }],
  }),
  loader: () => sasListStored(),
  component: DocumentsPage,
});

const FOLDERS = Object.keys(DOC_TYPES) as DocType[];
const isImage = (name: string) => /\.(png|jpe?g)$/i.test(name);

function DocumentsPage() {
  const docs = Route.useLoaderData();
  const { dossier } = Route.useSearch();
  const router = useRouter();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);
  // Réponses de l'IA conservées avec un document (vrais noms remis à l'affichage, en local).
  const [answersFor, setAnswersFor] = useState<{
    id: string;
    items: { id: string; request: string; answer: string; createdAt: string; author: string | null }[];
  } | null>(null);

  async function toggleAnswers(id: string) {
    if (answersFor?.id === id) {
      setAnswersFor(null);
      return;
    }
    try {
      setAnswersFor({ id, items: await sasAnswers({ data: { documentId: id } }) });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Réponses illisibles.");
    }
  }

  const count = (type: DocType) => docs.filter((d) => d.docType === type).length;
  const shown = dossier ? docs.filter((d) => d.docType === dossier) : docs;
  const title = dossier ? FOLDER_LABELS[dossier] : "Tous les documents";

  async function move(id: string, docType: DocType) {
    setBusyId(id);
    try {
      await sasMoveStored({ data: { id, docType } });
      toast.success(`Déplacé dans « ${FOLDER_LABELS[docType]} ».`);
      await router.invalidate();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Déplacement impossible.");
    } finally {
      setBusyId(null);
    }
  }

  async function trash(id: string, name: string) {
    if (!window.confirm(`Mettre « ${name} » à la corbeille ? Il sera supprimé définitivement dans 30 jours.`)) return;
    setBusyId(id);
    try {
      await sasTrashStored({ data: { id } });
      toast.success("Document mis à la corbeille.");
      await router.invalidate();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Suppression impossible.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">Documents</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Les documents stockés depuis le Sas, rangés automatiquement selon leur type. Un document mal rangé ? Déplacez-le
        vers le bon dossier.
      </p>

      <div className="mt-8 grid gap-6 md:grid-cols-[16rem_1fr]">
        <nav aria-label="Dossiers" className="rounded-lg border border-border bg-card p-2">
          <ul className="flex flex-col gap-0.5 text-sm">
            <li>
              <Link
                to="/documents"
                search={{}}
                aria-current={!dossier ? "page" : undefined}
                className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${!dossier ? "bg-primary/10 font-medium text-primary" : "hover:bg-secondary"}`}
              >
                {!dossier ? <FolderOpen aria-hidden className="size-4" /> : <Folder aria-hidden className="size-4" />}
                <span className="flex-1">Tous les documents</span>
                <span className="text-xs text-muted-foreground">{docs.length}</span>
              </Link>
            </li>
            {FOLDERS.map((type) => {
              const n = count(type);
              const active = dossier === type;
              return (
                <li key={type} className="pl-4">
                  <Link
                    to="/documents"
                    search={{ dossier: type }}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${active ? "bg-primary/10 font-medium text-primary" : n ? "hover:bg-secondary" : "text-muted-foreground hover:bg-secondary"}`}
                  >
                    {active ? <FolderOpen aria-hidden className="size-4" /> : <Folder aria-hidden className="size-4" />}
                    <span className="flex-1">{FOLDER_LABELS[type]}</span>
                    <span className="text-xs text-muted-foreground">{n}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <section aria-labelledby="dossier-title" className="min-w-0 rounded-lg border border-border bg-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
            <p id="dossier-title" className="text-sm">
              <span className="text-muted-foreground">Documents</span>
              {dossier && <span className="text-muted-foreground"> › </span>}
              {dossier && <span className="font-medium">{title}</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              {shown.length} élément{shown.length > 1 ? "s" : ""}
            </p>
          </div>

          {shown.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              Ce dossier est vide. Dans le{" "}
              <Link to="/sas" className="text-primary hover:underline">
                Sas IA
              </Link>
              , « Stocker seulement » range un document ici.
            </p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {shown.map((d) => {
                const Icon = isImage(d.fileName) ? FileImage : FileText;
                const open = answersFor?.id === d.id;
                return (
                  <li key={d.id} className="px-4 py-3 hover:bg-secondary/40">
                    <a
                      href={`/api/sas-document/${d.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-start gap-2 font-medium hover:text-primary hover:underline"
                    >
                      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span className="break-all">{d.fileName}</span>
                    </a>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 pl-6">
                      <p className="flex-1 text-xs text-muted-foreground">
                        {!dossier && `${FOLDER_LABELS[d.docType]} · `}
                        {new Date(d.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                        {d.author ? ` · ${d.author}` : ""}
                      </p>
                      <label className="sr-only" htmlFor={`move-${d.id}`}>Déplacer {d.fileName} vers</label>
                      <select
                        id={`move-${d.id}`}
                        value={d.docType}
                        disabled={busyId === d.id}
                        onChange={(e) => void move(d.id, e.target.value as DocType)}
                        className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
                      >
                        {FOLDERS.map((t) => (
                          <option key={t} value={t}>{FOLDER_LABELS[t]}</option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={d.answers === 0}
                        aria-expanded={open}
                        onClick={() => void toggleAnswers(d.id)}
                      >
                        Réponses de l'IA ({d.answers})
                      </Button>
                      {(d.docType === "contrat_travail" || d.docType === "avenant") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void navigate({ to: "/contrats/modele", search: { document: d.id } })}
                        >
                          Créer un modèle
                        </Button>
                      )}
                      <Button
                        size="sm"
                        disabled={busyId === d.id}
                        onClick={() => void navigate({ to: "/sas", search: { stocke: d.id } })}
                      >
                        Demander à l'IA
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === d.id}
                        onClick={() => void trash(d.id, d.fileName)}
                        aria-label={`Mettre ${d.fileName} à la corbeille`}
                      >
                        Supprimer
                      </Button>
                    </div>
                    {open && answersFor && (
                      <div className="mt-3 ml-6 flex flex-col gap-3">
                        {answersFor.items.map((a) => (
                          <article key={a.id} className="rounded-md border border-border bg-background p-3">
                            <p className="text-xs text-muted-foreground">
                              {new Date(a.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                              {a.author ? ` · ${a.author}` : ""}
                            </p>
                            {a.request && <p className="mt-1 text-xs italic text-muted-foreground">Demande : {a.request}</p>}
                            <div className="mt-2 max-h-96 overflow-auto">
                              <SimpleMarkdown text={a.answer} />
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
