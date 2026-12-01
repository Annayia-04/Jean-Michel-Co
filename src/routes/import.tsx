import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/AppShell";
import { listCampaigns } from "@/functions/campaigns";
import {
  listPendingCandidates,
  restoreCandidate,
  trashCandidate,
  uploadCvs,
} from "@/functions/candidates";
import { getGmailStatus, syncGmailNow } from "@/functions/gmail";
import { campaignAxes, summarizeAxes } from "@/lib/scoring";
import {
  CV_ACCEPT,
  CV_FORMATS_LABEL,
  MAX_FILES_PER_UPLOAD,
  MAX_FILE_MB,
  candidateCode,
  isCvFile,
} from "@/lib/candidate-types";

export const Route = createFileRoute("/import")({
  loader: async () => {
    const [campaigns, pending] = await Promise.all([listCampaigns(), listPendingCandidates()]);
    return { campaigns, pending, gmail: await getGmailStatus() };
  },
  head: () => ({
    meta: [
      {
        name: "description",
        content: "Importez les CV : ils sont anonymisés puis relus avant toute analyse.",
      },
      {
        property: "og:description",
        content: "Import des CV et masquage des informations personnelles.",
      },
    ],
  }),
  component: ImportPage,
});

type UploadResult = {
  fileName: string;
  ok: boolean;
  message: string;
  candidateId?: string;
  toReview?: boolean;
};

// Traitements réellement disponibles après le dépôt. Chaque CV est toujours anonymisé à la
// réception (ingestCv) et toujours relu par une personne avant l'analyse : seul le moment de
// la relecture change.
const TREATMENTS = [
  {
    id: "relire",
    label: "Anonymiser, puis relire et analyser tout de suite",
    help: "Après l'import, la relecture du premier CV s'ouvre. « Valider et analyser » passe au CV suivant.",
  },
  {
    id: "attente",
    label: "Anonymiser et mettre en attente de relecture",
    help: "Les CV rejoignent la liste « CV à traiter » ci-dessous : vous les relirez plus tard.",
  },
] as const;
type TreatmentId = (typeof TREATMENTS)[number]["id"];
const TREATMENT_STORAGE_KEY = "import-traitement";

// Traitement choisi pour chaque campagne, mémorisé dans ce navigateur (aucune donnée personnelle).
function loadTreatments(): Record<string, TreatmentId> {
  try {
    const saved = JSON.parse(localStorage.getItem(TREATMENT_STORAGE_KEY) ?? "{}") as Record<
      string,
      string
    >;
    return Object.fromEntries(
      Object.entries(saved).filter((e): e is [string, TreatmentId] =>
        TREATMENTS.some((t) => t.id === e[1]),
      ),
    );
  } catch {
    return {};
  }
}

function ImportPage() {
  const { campaigns, pending, gmail } = Route.useLoaderData();
  const { retentionMonths, user } = Route.useRouteContext();
  const [syncing, setSyncing] = useState(false);
  const router = useRouter();
  const navigate = useNavigate();
  const open = campaigns.filter((c) => c.status !== "Clôturée");
  const [campaignId, setCampaignId] = useState(open[0]?.id ?? "");
  const [treatments, setTreatments] = useState<Record<string, TreatmentId>>({});
  useEffect(() => setTreatments(loadTreatments()), []);
  const treatment: TreatmentId = treatments[campaignId] ?? "relire";
  const treatmentHelp = TREATMENTS.find((t) => t.id === treatment)?.help;
  const campaign = open.find((c) => c.id === campaignId);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<UploadResult[]>([]);
  const toReview = pending.filter((p) => p.status === "a_relire");

  function pick(list: FileList | null) {
    const dropped = Array.from(list ?? []);
    const accepted = dropped.filter((f) => isCvFile(f.name, f.type));
    const refused = dropped.length - accepted.length;
    if (refused > 0)
      toast.error(
        `${refused} fichier${refused > 1 ? "s" : ""} ignoré${refused > 1 ? "s" : ""} : formats acceptés ${CV_FORMATS_LABEL}.`,
      );
    if (accepted.length > MAX_FILES_PER_UPLOAD)
      toast.error(`${MAX_FILES_PER_UPLOAD} fichiers maximum par import.`);
    setFiles(accepted.slice(0, MAX_FILES_PER_UPLOAD));
    setResults([]);
  }

  // Un import par fichier : pas de requête géante, une progression visible,
  // et un fichier en échec n'empêche pas les autres d'arriver.
  async function upload() {
    if (!campaignId || files.length === 0) return;
    setUploading(true);
    setResults([]);
    const all: UploadResult[] = [];
    for (const [i, file] of files.entries()) {
      setProgress(i + 1);
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        all.push({
          fileName: file.name,
          ok: false,
          message: `Fichier trop lourd (${MAX_FILE_MB} Mo maximum).`,
        });
      } else {
        try {
          const form = new FormData();
          form.set("campaignId", campaignId);
          form.append("files", file);
          all.push(...(await uploadCvs({ data: form })));
        } catch (error) {
          all.push({
            fileName: file.name,
            ok: false,
            message: error instanceof Error ? error.message : "L'import a échoué.",
          });
        }
      }
      setResults([...all]);
    }
    setFiles([]);
    setUploading(false);
    setProgress(0);
    await router.invalidate();
    const ok = all.filter((r) => r.ok).length;
    if (ok) toast.success(`${ok} CV reçu${ok > 1 ? "s" : ""} et anonymisé${ok > 1 ? "s" : ""}.`);
    if (ok < all.length)
      toast.error(
        `${all.length - ok} fichier${all.length - ok > 1 ? "s" : ""} non importé${all.length - ok > 1 ? "s" : ""}.`,
      );
    const first = all.find((r) => r.ok && r.toReview && r.candidateId);
    if (treatment === "relire" && first?.candidateId) {
      await navigate({ to: "/relecture/$id", params: { id: first.candidateId } });
    }
  }

  function chooseTreatment(id: TreatmentId) {
    const next = { ...treatments, [campaignId]: id };
    setTreatments(next);
    try {
      localStorage.setItem(TREATMENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Stockage indisponible : le choix vaut pour cette visite seulement.
    }
  }

  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
        Réception des CV
      </h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Chaque CV est anonymisé dès sa réception, puis relu par vous avant d'être transmis à
        l'analyse. L'IA ne voit jamais la version d'origine.
      </p>

      <div className="mt-10 grid gap-6 md:grid-cols-[1.4fr_1fr]">
        <section
          aria-labelledby="drop-title"
          className="rounded-lg border border-border bg-card p-6"
        >
          <h2 id="drop-title" className="font-display text-2xl font-semibold">
            Déposer des CV
          </h2>
          {open.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Aucune campagne ouverte.{" "}
              <Link to="/rh" className="text-primary hover:underline">
                Créez une campagne
              </Link>{" "}
              pour déposer des CV.
            </p>
          ) : (
            <>
              <label className="mt-4 block text-sm font-medium" htmlFor="campaign">
                Campagne
              </label>
              <select
                id="campaign"
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {open.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                    {c.location ? ` — ${c.location}` : ""}
                  </option>
                ))}
              </select>
              <label className="mt-4 block text-sm font-medium" htmlFor="treatment">
                Traitement des CV
              </label>
              <select
                id="treatment"
                value={treatment}
                onChange={(e) => chooseTreatment(e.target.value as TreatmentId)}
                aria-describedby="treatment-help"
                className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {TREATMENTS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <p id="treatment-help" className="mt-1 text-xs text-muted-foreground">
                {treatmentHelp}
                {campaign &&
                  ` L'analyse notera chaque CV selon les axes de cette campagne : ${summarizeAxes(campaignAxes(campaign))}.`}
              </p>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  pick(e.dataTransfer.files);
                }}
                className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${dragging ? "border-primary bg-primary/5" : "border-border hover:bg-secondary/60"}`}
              >
                <input
                  type="file"
                  accept={CV_ACCEPT}
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    pick(e.target.files);
                    e.target.value = "";
                  }}
                />
                <span className="font-display text-lg">Déposez vos CV ici</span>
                <span className="mt-1 text-sm text-muted-foreground">
                  {CV_FORMATS_LABEL} · ou cliquez pour parcourir · {MAX_FILES_PER_UPLOAD} fichiers
                  de {MAX_FILE_MB} Mo maximum
                </span>
              </label>
              {files.length > 0 && (
                <div className="mt-4">
                  <ul className="space-y-1 text-sm">
                    {files.map((f) => (
                      <li key={f.name} className="truncate">
                        {f.name}{" "}
                        <span className="text-muted-foreground">
                          ({Math.round(f.size / 1024)} Ko)
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={upload}
                    disabled={uploading}
                    className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                  >
                    {uploading
                      ? `Anonymisation en cours… ${progress}/${files.length}`
                      : `Importer ${files.length} CV`}
                  </button>
                </div>
              )}
              {results.length > 0 && (
                <ul className="mt-4 space-y-1 text-sm" aria-live="polite">
                  {results.map((r) => (
                    <li key={r.fileName} className={r.ok ? "" : "text-destructive"}>
                      {r.ok ? "✓" : "✗"} <span className="font-medium">{r.fileName}</span> —{" "}
                      {r.message}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section
          aria-labelledby="gmail-title"
          className="rounded-lg border border-border bg-card p-6"
        >
          <h2 id="gmail-title" className="font-display text-2xl font-semibold">
            Boîte Gmail
          </h2>
          {!gmail.configured || !gmail.connected ? (
            <p className="mt-2 text-sm text-muted-foreground">
              La boîte n'est pas encore connectée.{" "}
              {user?.role === "admin" ? (
                <Link
                  to="/parametres"
                  hash="gmail"
                  className="font-medium text-primary hover:underline"
                >
                  La configurer dans les Paramètres
                </Link>
              ) : (
                "L'administrateur peut la configurer dans les Paramètres."
              )}
            </p>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted-foreground">
                Les pièces jointes reçues (libellés des campagnes et boîte de réception) sont relevées
                {gmail.frequency === "manuel"
                  ? " quand vous cliquez sur « Relever la boîte »"
                  : gmail.frequency === "15"
                    ? " toutes les 15 minutes"
                    : " toutes les heures"}
                , puis proposées dans le{" "}
                <Link to="/sas" className="font-medium text-primary hover:underline">Sas IA</Link> : rien
                n'est importé sans votre validation.
              </p>
              <p className="mt-3 flex items-center gap-2 text-sm">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-success" />
                <span>{gmail.address}</span>
              </p>
              {gmail.lastSync && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Dernière relève :{" "}
                  {format(new Date(gmail.lastSync.at), "d MMM à HH:mm", { locale: fr })} ·{" "}
                  {gmail.lastSync.message}
                </p>
              )}
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const summary = await syncGmailNow();
                    await router.invalidate();
                    if (summary.ok) toast.success(summary.message);
                    else toast.error(summary.message);
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "L'import a échoué.");
                  } finally {
                    setSyncing(false);
                  }
                }}
                className="mt-4 rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-60"
              >
                {syncing ? "Relève en cours…" : "Relever la boîte"}
              </button>
            </>
          )}
          <ul className="mt-4 space-y-2 text-sm">
            {open
              .filter((c) => c.gmailLabel)
              .map((c) => (
                <li key={c.id} className="flex justify-between gap-4 border-b border-border pb-2">
                  <span className="font-mono text-xs">{c.gmailLabel}</span>
                  <span className="text-muted-foreground">→ {c.title}</span>
                </li>
              ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="queue-title" className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="queue-title" className="font-display text-3xl font-semibold">
              CV à traiter
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Vérifiez que rien d'identifiant ne subsiste, puis lancez l'analyse. Les CV sont
              supprimés automatiquement {retentionMonths} mois après leur réception.
            </p>
          </div>
          {toReview[0] && (
            <Link
              to="/relecture/$id"
              params={{ id: toReview[0].id }}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Relire les {toReview.length} CV
            </Link>
          )}
        </div>
        {pending.length === 0 ? (
          <p className="mt-6 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
            Rien à traiter pour l'instant.
          </p>
        ) : (
          <ul className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold">
                    {candidateCode(p.seq)}{" "}
                    <span className="font-sans font-normal text-muted-foreground">
                      · {p.campaignTitle}
                    </span>
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {p.fileName} · reçu le{" "}
                    {format(p.receivedAt, "d MMM yyyy à HH:mm", { locale: fr })}
                    {p.error && <span className="text-destructive"> · {p.error}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <StatusBadge status={p.status} />
                  {p.status === "illisible" ? (
                    <>
                      <a
                        href={`/api/cv/${p.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-primary hover:underline"
                      >
                        Ouvrir le fichier
                      </a>
                      <button
                        type="button"
                        className="font-medium text-muted-foreground hover:text-destructive hover:underline"
                        onClick={async () => {
                          try {
                            await trashCandidate({ data: p.id });
                            await router.invalidate();
                            toast.success(`${candidateCode(p.seq)} mis à la corbeille.`, {
                              action: {
                                label: "Annuler",
                                onClick: () =>
                                  void restoreCandidate({ data: p.id }).then(() =>
                                    router.invalidate(),
                                  ),
                              },
                            });
                          } catch (error) {
                            toast.error(
                              error instanceof Error ? error.message : "L'opération a échoué.",
                            );
                          }
                        }}
                      >
                        Mettre à la corbeille
                      </button>
                    </>
                  ) : p.status !== "en_analyse" ? (
                    <Link
                      to="/relecture/$id"
                      params={{ id: p.id }}
                      className="font-medium text-primary hover:underline"
                    >
                      {p.status === "erreur" ? "Réessayer" : "Relire"}
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AppShell>
  );
}
