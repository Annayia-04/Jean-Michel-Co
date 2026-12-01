import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { SimpleMarkdown } from "@/components/SimpleMarkdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { listCampaigns } from "@/functions/campaigns";
import { getGmailStatus, syncGmailNow } from "@/functions/gmail";
import { mailAccept, mailIgnore, mailList } from "@/functions/mail";
import {
  sasAddToCampaign,
  sasAsk,
  sasCampaignBrief,
  sasForget,
  sasLabelValues,
  sasListStored,
  sasPreview,
  sasReceive,
  sasRestore,
  sasStore,
  sasStoredForAi,
  sasTrashStored,
  sasValidate,
} from "@/functions/sas";
import { BLANK, docxBlob, fillDocument, placeholdersOf, remainingMarkers } from "@/lib/word-export";
import { MAX_FILE_MB } from "@/lib/candidate-types";
import type { Kind } from "@/lib/pseudonymize";
import {
  DOC_TYPES,
  KIND_LABELS,
  KIND_ORDER,
  MANUAL_KINDS,
  PROMPTS,
  SAS_ACCEPT,
  SAS_FORMATS_LABEL,
  buildClaudeMessage,
  cvRequestFor,
  type DocType,
  type SasPreview,
} from "@/lib/sas";

// Réglage d'entrée facultatif (espaces Contrats et Devis) : type de document et demande choisie.
// stocke : document stocké à ouvrir directement à l'étape « Demander à l'IA » (depuis l'explorateur).
type SasSearch = { type?: DocType; demande?: string; stocke?: string };

export const Route = createFileRoute("/sas")({
  validateSearch: (search: Record<string, unknown>): SasSearch => ({
    ...(typeof search["type"] === "string" && search["type"] in DOC_TYPES ? { type: search["type"] as DocType } : {}),
    ...(typeof search["demande"] === "string" && PROMPTS.some((p) => p.id === search["demande"])
      ? { demande: search["demande"] }
      : {}),
    ...(typeof search["stocke"] === "string" && /^[0-9a-f-]{36}$/i.test(search["stocke"])
      ? { stocke: search["stocke"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { name: "description", content: "Sas : utilisez l'IA sur vos documents sans exposer les noms de personnes ou d'entreprises." },
    ],
  }),
  loader: async () => {
    const [stored, all, mail, gmail] = await Promise.all([sasListStored(), listCampaigns(), mailList(), getGmailStatus()]);
    // Campagnes en cours, pour traiter un CV selon le poste.
    const campaigns = all.filter((c) => c.status !== "Clôturée").map((c) => ({ id: c.id, title: c.title, location: c.location }));
    return { stored, campaigns, mail, gmailConfigured: gmail.configured };
  },
  component: SasPage,
});

type Step = "depot" | "relecture" | "demande" | "restitution" | "document";
type LabelValue = { label: string; kind: Kind; value: string };

// Demandes qui produisent un nouveau document à compléter puis exporter en Word.
const NEW_DOCUMENT_PROMPTS: Record<string, string> = {
  avenant_cdi: "Avenant au contrat de travail",
  dupliquer_contrat: "Contrat de travail",
};
type Restored = { restored: string; replaced: number; unknown: string[]; alreadyClear: number };

const STEPS: { id: Step; label: string }[] = [
  { id: "depot", label: "Déposer" },
  { id: "relecture", label: "Vérifier" },
  { id: "demande", label: "Demander à l'IA" },
  { id: "restitution", label: "Restaurer" },
];

const REVIEW_TARGET_S = 120;

function duration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

// Téléchargement d'un fichier produit dans le navigateur. L'adresse temporaire est libérée un peu
// plus tard : la libérer aussitôt peut annuler le téléchargement dans certains navigateurs.
function saveBlob(blob: Blob, fileName: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

async function copyText(text: string, success: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(success);
  } catch {
    toast.error("Copie refusée par le navigateur : sélectionnez le texte et copiez-le à la main (Ctrl+C).");
  }
}

function SasPage() {
  const preset = Route.useSearch();
  const [step, setStep] = useState<Step>("depot");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<SasPreview | null>(null);
  const [keep, setKeep] = useState<string[]>([]);
  const [manual, setManual] = useState<{ kind: Kind; value: string }[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [docType, setDocType] = useState<DocType>(preset.type ?? "autre");
  const [newTerm, setNewTerm] = useState("");
  const [newKind, setNewKind] = useState<Kind>("PERSONNE");
  const [reviewStart, setReviewStart] = useState(0);
  const [taskStart, setTaskStart] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [reviewSeconds, setReviewSeconds] = useState(0);
  const [validatedText, setValidatedText] = useState("");
  const [promptId, setPromptId] = useState<string>(preset.demande ?? "resume");
  const [request, setRequest] = useState("");
  const [answer, setAnswer] = useState("");
  const [restored, setRestored] = useState<Restored | null>(null);
  const [taskSeconds, setTaskSeconds] = useState(0);
  const [labelValues, setLabelValues] = useState<LabelValue[]>([]);
  const [labelEdits, setLabelEdits] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [docTitle, setDocTitle] = useState("");
  const { orgName } = Route.useRouteContext();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const previewTicket = useRef(0);
  const [storedName, setStoredName] = useState<string | null>(null);
  // Document enregistré dans « Documents » (à la validation ou ouvert depuis l'explorateur).
  const [storedId, setStoredId] = useState<string | null>(null);
  const { stored, campaigns, mail, gmailConfigured } = Route.useLoaderData();
  const [syncing, setSyncing] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const router = useRouter();

  // Ouvert depuis l'explorateur « Documents » : le document stocké passe directement à la demande.
  useEffect(() => {
    if (preset.stocke) void openStored(preset.stocke);
  }, [preset.stocke]);

  // Chronomètre de la relecture (objectif : moins de 2 minutes).
  useEffect(() => {
    if (step !== "relecture") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [step]);

  const prompts = useMemo(() => PROMPTS.filter((p) => (p.types as readonly string[]).includes(docType)), [docType]);
  useEffect(() => {
    const first = prompts.find((p) => p.id === promptId) ?? prompts[0];
    if (first) {
      setPromptId(first.id);
      setRequest(first.text);
    }
    // Seul le changement de type de document doit réinitialiser la demande.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompts]);

  function reset() {
    if (preview && step === "relecture") void sasForget({ data: { id: preview.id } });
    setStep("depot");
    setPreview(null);
    setKeep([]);
    setManual([]);
    setDismissed([]);
    setValidatedText("");
    setAnswer("");
    setRestored(null);
    setStoredName(null);
    setStoredId(null);
  }

  async function receive(file: File | undefined) {
    setStoredName(null);
    if (!file) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      toast.error(`Fichier trop lourd (${MAX_FILE_MB} Mo maximum).`);
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const p = await sasReceive({ data: form });
      setPreview(p);
      // Ouvert depuis Contrats ou Devis : le type choisi l'emporte sur celui deviné.
      setDocType(preset.type ?? p.docType);
      setKeep([]);
      setManual([]);
      setDismissed([]);
      setTaskStart(Date.now());
      setReviewStart(Date.now());
      setNow(Date.now());
      setStep("relecture");
      setTimeout(() => reviewHeading.current?.focus(), 50);
    } catch (e) {
      toast.error(errorText(e, "Lecture du fichier impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function refresh(next: { keep?: string[]; manual?: { kind: Kind; value: string }[]; docType?: DocType }) {
    if (!preview) return;
    const k = next.keep ?? keep;
    const m = next.manual ?? manual;
    const d = next.docType ?? docType;
    setKeep(k);
    setManual(m);
    setDocType(d);
    // Clics rapprochés : seule la réponse à la dernière demande est affichée.
    const ticket = ++previewTicket.current;
    try {
      const next = await sasPreview({ data: { id: preview.id, keep: k, manual: m, docType: d } });
      if (ticket === previewTicket.current) setPreview(next);
    } catch (e) {
      toast.error(errorText(e, "Mise à jour impossible."));
    }
  }

  function toggleGroup(originals: string[], masked: boolean) {
    void refresh({ keep: masked ? keep.filter((k) => !originals.includes(k)) : [...keep, ...originals] });
  }

  function addTerm(value: string, kind: Kind) {
    const v = value.trim();
    if (v.length < 2) return;
    void refresh({ manual: [...manual, { kind, value: v }], keep: keep.filter((k) => k !== v) });
    setNewTerm("");
  }

  async function validate() {
    if (!preview) return;
    setBusy(true);
    try {
      const v = await sasValidate({ data: { id: preview.id, keep, manual, docType } });
      setStoredId(v.storedId || null);
      setReviewSeconds(Math.round((Date.now() - reviewStart) / 1000));
      setValidatedText(v.labeledText);
      setStep("demande");
    } catch (e) {
      toast.error(errorText(e, "Validation impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function copyForClaude() {
    if (!request.trim()) {
      toast.error("Écrivez votre demande avant de copier.");
      return;
    }
    await copyText(
      buildClaudeMessage(request, validatedText),
      "Copié : collez-le dans Claude, puis revenez coller sa réponse ici.",
    );
  }

  // CV : la demande reprend l'intitulé et les critères de la campagne choisie.
  async function applyCampaign(id: string) {
    setCampaignId(id);
    if (!id) return;
    try {
      const { brief } = await sasCampaignBrief({ data: { campaignId: id } });
      setPromptId("comparer_cv");
      setRequest(cvRequestFor(brief));
    } catch (e) {
      toast.error(errorText(e, "Campagne illisible."));
    }
  }

  async function addToCampaign() {
    if (!storedId || !campaignId) return;
    setBusy(true);
    try {
      await sasAddToCampaign({ data: { documentId: storedId, campaignId } });
      toast.success("CV ajouté à la campagne : il attend sa relecture dans RH › Réception des CV.");
    } catch (e) {
      toast.error(errorText(e, "Ajout à la campagne impossible."));
    } finally {
      setBusy(false);
    }
  }

  // Arrivée à l'étape de demande avec un CV : première campagne en cours proposée.
  useEffect(() => {
    if (step === "demande" && docType === "cv" && !campaignId && campaigns[0]) void applyCampaign(campaigns[0].id);
  }, [step, docType, campaignId, campaigns]);

  // Envoi direct à l'IA (clé OpenAI des Paramètres) : la réponse revient avec les vrais noms.
  async function askNow() {
    setBusy(true);
    try {
      const r = await sasAsk({ data: { labeledText: validatedText, request, documentId: storedId ?? undefined } });
      setAnswer(r.answer);
      setRestored({ restored: r.restored, replaced: r.replaced, unknown: r.unknown, alreadyClear: r.alreadyClear });
      setTaskSeconds(Math.round((Date.now() - taskStart) / 1000));
      setStep("restitution");
    } catch (e) {
      toast.error(errorText(e, "L'IA n'a pas pu répondre."));
    } finally {
      setBusy(false);
    }
  }

  // « Stocker seulement » : le document relu est enregistré dans la base, sans envoi à l'IA.
  async function storeOnly() {
    if (!preview) return;
    setBusy(true);
    try {
      await sasStore({ data: { id: preview.id, keep, manual, docType } });
      toast.success("Document stocké. Retrouvez-le dans « Documents stockés ».");
      setStep("depot");
      setPreview(null);
      await router.invalidate();
    } catch (e) {
      toast.error(errorText(e, "Stockage impossible."));
    } finally {
      setBusy(false);
    }
  }

  // Boîte mail : relève à la demande, puis validation de chaque pièce jointe proposée.
  async function syncMail() {
    setSyncing(true);
    try {
      const r = await syncGmailNow();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      await router.invalidate();
    } catch (e) {
      toast.error(errorText(e, "Relève impossible."));
    } finally {
      setSyncing(false);
    }
  }

  async function acceptMail(id: string) {
    setBusy(true);
    try {
      const r = await mailAccept({ data: { id } });
      toast.success(r.message);
      if (r.kind === "sas" && r.pendingId) {
        // Le document est déjà lu et étiqueté côté serveur : on passe à sa relecture.
        const p = await sasPreview({ data: { id: r.pendingId, keep: [], manual: [] } });
        setPreview(p);
        setDocType(p.docType);
        setKeep([]);
        setManual([]);
        setDismissed([]);
        setStoredName(null);
        setTaskStart(Date.now());
        setReviewStart(Date.now());
        setNow(Date.now());
        setStep("relecture");
      }
      await router.invalidate();
    } catch (e) {
      toast.error(errorText(e, "Import impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function ignoreMail(id: string) {
    try {
      await mailIgnore({ data: { id } });
      await router.invalidate();
    } catch (e) {
      toast.error(errorText(e, "Action impossible."));
    }
  }

  // Document stocké : nouvelle demande à l'IA à partir de sa version étiquetée, sans nouveau dépôt.
  async function openStored(id: string) {
    setBusy(true);
    try {
      const doc = await sasStoredForAi({ data: { id } });
      setPreview(null);
      setStoredName(doc.fileName);
      setStoredId(id);
      setValidatedText(doc.labeledText);
      setDocType(doc.docType);
      setAnswer("");
      setRestored(null);
      setReviewSeconds(0);
      setTaskStart(Date.now());
      setStep("demande");
    } catch (e) {
      toast.error(errorText(e, "Ouverture impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function trashStored(id: string, name: string) {
    if (!window.confirm(`Mettre « ${name} » à la corbeille ? Il sera supprimé définitivement dans 30 jours.`)) return;
    try {
      await sasTrashStored({ data: { id } });
      toast.success("Document mis à la corbeille.");
      await router.invalidate();
    } catch (e) {
      toast.error(errorText(e, "Suppression impossible."));
    }
  }

  async function restoreNames() {
    setBusy(true);
    try {
      const r = await sasRestore({ data: { text: answer, documentId: storedId ?? undefined, request } });
      setRestored(r);
      setTaskSeconds(Math.round((Date.now() - taskStart) / 1000));
      setStep("restitution");
    } catch (e) {
      toast.error(errorText(e, "Restauration impossible."));
    } finally {
      setBusy(false);
    }
  }

  // Nouveau document : valeur actuelle de chaque étiquette (modifiable) et champs à compléter.
  async function prepareDocument() {
    setBusy(true);
    try {
      const values = await sasLabelValues({ data: { text: answer } });
      setLabelValues(values);
      setLabelEdits(Object.fromEntries(values.map((v) => [v.label, v.value])));
      setFields(Object.fromEntries(placeholdersOf(answer).map((p) => [p, ""])));
      setDocTitle(NEW_DOCUMENT_PROMPTS[promptId] ?? "Document");
      setStep("document");
    } catch (e) {
      toast.error(errorText(e, "Préparation impossible."));
    } finally {
      setBusy(false);
    }
  }

  const finalText = useMemo(() => fillDocument(answer, labelEdits, fields), [answer, labelEdits, fields]);
  const missingFields = Object.values(fields).filter((v) => !v.trim()).length;

  async function downloadWord() {
    const left = remainingMarkers(finalText);
    if (left.labels.length) {
      toast.error(`Étiquettes inconnues encore présentes : ${left.labels.join(", ")}. Corrigez la réponse.`);
      return;
    }
    try {
      const blob = await docxBlob(finalText, { title: docTitle || "Document", organisation: orgName });
      saveBlob(blob, `${(docTitle || "Document").replace(/[\\/:*?"<>|]/g, "-")}.docx`);
      toast.success("Document Word téléchargé.");
    } catch (e) {
      toast.error(errorText(e, "Création du document Word impossible."));
    }
  }

  function download() {
    if (!restored) return;
    const blob = new Blob([restored.restored], { type: "text/plain;charset=utf-8" });
    saveBlob(blob, `${(preview?.fileName ?? storedName ?? "document").replace(/\.[^.]+$/, "")} - reponse IA.txt`);
  }

  const elapsed = Math.max(0, Math.round((now - reviewStart) / 1000));
  const suspects = (preview?.suspects ?? []).filter((s) => !dismissed.includes(s));
  const stepIndex = step === "document" ? 3 : STEPS.findIndex((s) => s.id === step);
  const offerDocument = promptId in NEW_DOCUMENT_PROMPTS || placeholdersOf(answer).length > 0;

  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">Sas IA</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Utilisez l'IA sur vos contrats, devis ou CV sans lui confier de noms : les personnes et les entreprises sont
        remplacées par des étiquettes, vous vérifiez, puis les vrais noms reviennent dans la réponse. Le document
        d'origine ne quitte pas cet ordinateur.
      </p>

      <ol className="mt-8 flex flex-wrap gap-2" aria-label="Étapes">
        {STEPS.map((s, i) => (
          <li
            key={s.id}
            aria-current={i === stepIndex ? "step" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${i === stepIndex ? "border-primary bg-primary text-primary-foreground" : i < stepIndex ? "border-primary/40 text-primary" : "border-border text-muted-foreground"}`}
          >
            {i + 1}. {s.label}
          </li>
        ))}
      </ol>

      {step === "depot" && (
        <section aria-labelledby="depot-title" className="mt-6 rounded-lg border border-border bg-card p-6">
          <h2 id="depot-title" className="font-display text-2xl font-semibold">Déposer un document</h2>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void receive(e.dataTransfer.files[0]);
            }}
            className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${dragging ? "border-primary bg-primary/5" : "border-border hover:bg-secondary/60"}`}
          >
            <input
              type="file"
              accept={SAS_ACCEPT}
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void receive(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <span className="font-display text-lg">{busy ? "Lecture et étiquetage… (un scan peut prendre quelques secondes par page)" : "Déposez un contrat, un devis ou un CV"}</span>
            <span className="mt-1 text-sm text-muted-foreground">
              {SAS_FORMATS_LABEL} · {MAX_FILE_MB} Mo maximum · ou cliquez pour parcourir
            </span>
          </label>
        </section>
      )}

      {step === "depot" && (
        <section aria-labelledby="mail-title" className="mt-6 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="mail-title" className="font-display text-2xl font-semibold">
              Reçus par e-mail{mail.length ? ` (${mail.length})` : ""}
            </h2>
            {gmailConfigured && (
              <Button size="sm" variant="outline" disabled={syncing} onClick={() => void syncMail()}>
                {syncing ? "Relève en cours…" : "Relever la boîte maintenant"}
              </Button>
            )}
          </div>
          {!gmailConfigured ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Boîte Gmail non configurée : l'administratrice la relie dans Paramètres › Boîte Gmail.
            </p>
          ) : mail.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Aucune pièce jointe à importer. Les pièces jointes reçues sont proposées ici ; rien n'est importé sans votre accord.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-md border border-border">
              {mail.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="break-all font-medium">{m.fileName}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.campaignTitle ? `CV pour « ${m.campaignTitle} »` : DOC_TYPES[m.docType]}
                      {m.fromAddress ? ` · de ${m.fromAddress}` : ""}
                      {m.receivedAt ? ` · ${new Date(m.receivedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : ""}
                    </p>
                    {m.subject && <p className="truncate text-xs text-muted-foreground">Objet : {m.subject}</p>}
                  </div>
                  <Button size="sm" disabled={busy} onClick={() => void acceptMail(m.id)}>
                    {m.campaignId ? "Importer dans la campagne" : "Importer dans le Sas"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void ignoreMail(m.id)} aria-label={`Ignorer ${m.fileName}`}>
                    Ignorer
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {step === "depot" && (
        <section aria-labelledby="stockes-title" className="mt-6 rounded-lg border border-border bg-card p-6">
          <h2 id="stockes-title" className="font-display text-2xl font-semibold">Documents stockés</h2>
          {stored.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Aucun document stocké. Pendant la relecture, « Stocker seulement » enregistre un document sans l'envoyer à l'IA.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-md border border-border">
              {stored.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{d.fileName}</p>
                    <p className="text-xs text-muted-foreground">
                      {DOC_TYPES[d.docType]} · {new Date(d.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                      {d.author ? ` · ${d.author}` : ""}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" asChild>
                    <a href={`/api/sas-document/${d.id}`} target="_blank" rel="noreferrer">Ouvrir le fichier</a>
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void openStored(d.id)}>Demander à l'IA</Button>
                  <Button size="sm" variant="ghost" onClick={() => void trashStored(d.id, d.fileName)} aria-label={`Mettre ${d.fileName} à la corbeille`}>
                    Supprimer
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {step === "relecture" && preview && (
        <section aria-labelledby="relecture-title" className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div className="rounded-lg border border-border bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="relecture-title" ref={reviewHeading} tabIndex={-1} className="font-display text-2xl font-semibold focus:outline-none">
                  Vérifiez ce qui sera masqué
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">{preview.fileName}</p>
              </div>
              <p
                className={`rounded-md px-3 py-1 font-mono text-sm ${elapsed <= REVIEW_TARGET_S ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}
                aria-label={`Temps de relecture : ${duration(elapsed)}`}
              >
                ⏱ {duration(elapsed)}
              </p>
            </div>

            <label className="mt-4 block text-sm font-medium" htmlFor="doc-type">Type de document</label>
            <select
              id="doc-type"
              value={docType}
              onChange={(e) => void refresh({ docType: e.target.value as DocType })}
              className="mt-1 flex h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {Object.entries(DOC_TYPES).map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>

            {preview.duplicate && (
              <p role="status" className="mt-4 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900">
                Attention : {preview.duplicate.count > 1 ? `${preview.duplicate.count} documents portent` : "un document porte"} déjà
                ce nom dans « Documents » (le plus récent enregistré le{" "}
                {new Date(preview.duplicate.lastAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}).
                Valider en créera un exemplaire de plus. S'il s'agit du même document, abandonnez et utilisez celui
                déjà enregistré.
              </p>
            )}
            {preview.ocr && (
              <p className="mt-4 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900">
                Document scanné : son texte a été lu par reconnaissance de caractères, sur cet ordinateur. Une lettre
                mal lue peut faire échapper un nom au masquage : regardez la liste avec attention.
                {preview.truncated && " Seules les 15 premières pages ont été lues."}
              </p>
            )}
            {preview.author && (
              <p className="mt-4 rounded-md bg-secondary px-3 py-2 text-sm">
                Auteur indiqué dans les propriétés du fichier : <strong>{preview.author}</strong>. Il est recherché et
                masqué dans le texte ; seul le texte part vers l'IA, jamais le fichier.
              </p>
            )}

            <p className="mt-4 text-sm text-muted-foreground">
              Décochez un élément masqué à tort. Chaque étiquette remplace toujours la même personne ou entreprise.
            </p>
            {KIND_ORDER.filter((k) => preview.groups.some((g) => g.kind === k)).map((kind) => (
              <fieldset key={kind} className="mt-4">
                <legend className="text-sm font-semibold">{KIND_LABELS[kind]}</legend>
                <ul className="mt-1 divide-y divide-border rounded-md border border-border">
                  {preview.groups
                    .filter((g) => g.kind === kind)
                    .map((g) => (
                      <li key={g.label} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <input
                          type="checkbox"
                          id={`g-${g.label}`}
                          checked
                          onChange={() => toggleGroup(g.originals, false)}
                          className="size-4 accent-primary"
                        />
                        <label htmlFor={`g-${g.label}`} className="flex flex-1 flex-wrap items-baseline gap-x-3">
                          <span className="font-medium">{g.originals.join(" / ")}</span>
                          <span className="font-mono text-xs text-muted-foreground">[{g.label}]</span>
                        </label>
                        <span className="text-xs text-muted-foreground">×{g.count}</span>
                      </li>
                    ))}
                </ul>
              </fieldset>
            ))}
            {keep.length > 0 && (
              <div className="mt-4 text-sm">
                <p className="font-semibold">Laissés en clair</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {keep.map((k) => (
                    <li key={k}>
                      <button
                        type="button"
                        onClick={() => toggleGroup([k], true)}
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

            <details className="mt-6 rounded-md border border-border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Voir le texte qui sera envoyé</summary>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap border-t border-border p-3 text-xs">{preview.labeledText}</pre>
            </details>
          </div>

          <aside className="flex flex-col gap-6">
            <div className="rounded-lg border border-border bg-card p-6">
              <h3 className="font-display text-lg font-semibold">Un oubli ?</h3>
              <p className="mt-1 text-sm text-muted-foreground">Le terme sera masqué ici et dans tous vos documents suivants.</p>
              <form
                className="mt-3 flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addTerm(newTerm, newKind);
                }}
              >
                <label className="sr-only" htmlFor="new-term">Terme à masquer</label>
                <Input id="new-term" value={newTerm} onChange={(e) => setNewTerm(e.target.value)} placeholder="Nom, entreprise, référence…" />
                <div className="flex gap-2">
                  <label className="sr-only" htmlFor="new-kind">Type</label>
                  <select
                    id="new-kind"
                    value={newKind}
                    onChange={(e) => setNewKind(e.target.value as Kind)}
                    className="h-9 flex-1 rounded-md border border-input bg-transparent px-2 text-sm"
                  >
                    {MANUAL_KINDS.map((m) => (
                      <option key={m.kind} value={m.kind}>{m.label}</option>
                    ))}
                  </select>
                  <Button type="submit" variant="secondary">Masquer</Button>
                </div>
              </form>
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              <h3 className="font-display text-lg font-semibold">Mots à vérifier</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Mots avec une majuscule qui n'ont pas été masqués. Un nom de personne ou d'entreprise ? Masquez-le.
              </p>
              {suspects.length === 0 ? (
                <p className="mt-3 text-sm">Aucun mot suspect.</p>
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {suspects.map((w) => (
                    <li key={w} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="flex-1 font-medium">{w}</span>
                      <Button size="sm" variant="outline" onClick={() => addTerm(w, "PERSONNE")}>Personne</Button>
                      <Button size="sm" variant="outline" onClick={() => addTerm(w, "ENTREPRISE")}>Entreprise</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDismissed([...dismissed, w])} aria-label={`${w} peut rester visible`}>
                        OK
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              {preview.leaks.length > 0 && (
                <p role="alert" className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  Encore visible dans le texte : {preview.leaks.join(", ")}. Masquez-le avant de continuer.
                </p>
              )}
              <Button className="w-full" disabled={busy || preview.leaks.length > 0} onClick={() => void validate()}>
                Valider et demander à l'IA
              </Button>
              <Button
                className="mt-2 w-full"
                variant="outline"
                disabled={busy || preview.leaks.length > 0}
                onClick={() => void storeOnly()}
              >
                Enregistrer seulement
              </Button>
              <p className="mt-1 text-xs text-muted-foreground">
                Enregistre le fichier et sa version étiquetée dans la base, sans rien envoyer à l'IA.
              </p>
              <Button className="mt-2 w-full" variant="ghost" onClick={reset}>Abandonner ce document</Button>
            </div>
          </aside>
        </section>
      )}

      {step === "demande" && (
        <section aria-labelledby="demande-title" className="mt-6 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="demande-title" className="font-display text-2xl font-semibold">Demandez à l'IA</h2>
            {reviewSeconds > 0 ? (
              <p className={`rounded-md px-3 py-1 text-sm ${reviewSeconds <= REVIEW_TARGET_S ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
                Relu en {duration(reviewSeconds)}
              </p>
            ) : (
              <p className="rounded-md bg-secondary px-3 py-1 text-sm">Document stocké, déjà relu</p>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Seuls votre demande et le texte étiqueté sont envoyés. Les vrais noms sont remis automatiquement dans la réponse.
          </p>
          <label className="mt-4 block text-sm font-medium" htmlFor="prompt">Demande prête à l'emploi</label>
          <select
            id="prompt"
            value={promptId}
            onChange={(e) => {
              setPromptId(e.target.value);
              setRequest(PROMPTS.find((p) => p.id === e.target.value)?.text ?? "");
            }}
            className="mt-1 flex h-9 w-full max-w-md rounded-md border border-input bg-transparent px-3 text-sm shadow-sm"
          >
            {prompts.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          {docType === "cv" && (
            <div className="mt-4 rounded-md border border-border p-3">
              <label className="block text-sm font-medium" htmlFor="campaign">Campagne de recrutement</label>
              {campaigns.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">Aucune campagne en cours dans l'espace RH.</p>
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <select
                    id="campaign"
                    value={campaignId}
                    onChange={(e) => void applyCampaign(e.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 text-sm shadow-sm"
                  >
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                        {c.location ? ` (${c.location})` : ""}
                      </option>
                    ))}
                  </select>
                  <Button variant="outline" size="sm" disabled={busy || !storedId || !campaignId} onClick={() => void addToCampaign()}>
                    Ajouter ce CV à la campagne
                  </Button>
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                La demande reprend l'intitulé et les critères de la campagne. « Ajouter » fait entrer le CV dans l'espace RH, où il sera analysé avec les autres.
              </p>
            </div>
          )}
          <label className="mt-4 block text-sm font-medium" htmlFor="request">Votre demande (modifiable)</label>
          <Textarea id="request" rows={5} value={request} onChange={(e) => setRequest(e.target.value)} className="mt-1" />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button disabled={busy || !request.trim()} onClick={() => void askNow()}>
              {busy ? "L'IA rédige sa réponse…" : "Envoyer à l'IA"}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                toast.success("Document enregistré dans « Documents ».");
                reset();
                void router.invalidate();
              }}
            >
              Terminer sans demander à l'IA
            </Button>
            {busy && <span className="text-sm text-muted-foreground" aria-live="polite">Jusqu'à une minute pour un long document.</span>}
          </div>

          <details className="mt-8 rounded-md border border-border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
              Utiliser plutôt mon propre Claude (copier-coller)
            </summary>
            <div className="border-t border-border p-3">
              <div className="flex flex-wrap gap-3">
                <Button variant="outline" onClick={() => void copyForClaude()}>1. Copier pour Claude</Button>
                <Button variant="outline" asChild>
                  <a href="https://claude.ai/new" target="_blank" rel="noreferrer">2. Ouvrir Claude</a>
                </Button>
              </div>
              <label className="mt-4 block text-sm font-medium" htmlFor="answer">3. Collez ici la réponse de Claude</label>
              <Textarea id="answer" rows={8} value={answer} onChange={(e) => setAnswer(e.target.value)} className="mt-1 font-mono text-xs" />
              <Button className="mt-3" variant="outline" disabled={busy || !answer.trim()} onClick={() => void restoreNames()}>
                Remettre les vrais noms
              </Button>
            </div>
          </details>
        </section>
      )}

      {step === "restitution" && restored && (
        <section aria-labelledby="restitution-title" className="mt-6 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="restitution-title" className="font-display text-2xl font-semibold">Réponse avec les vrais noms</h2>
            <p className="rounded-md bg-secondary px-3 py-1 text-sm">
              Tâche complète en {duration(taskSeconds)}
              {reviewSeconds > 0 ? ` · relecture ${duration(reviewSeconds)}` : ""}
            </p>
          </div>
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
            {restored.replaced} étiquette{restored.replaced > 1 ? "s" : ""} remplacée{restored.replaced > 1 ? "s" : ""}.
            {restored.unknown.length > 0 && ` Inconnues (laissées telles quelles) : ${restored.unknown.join(", ")}.`}
          </p>
          <div className="mt-4 max-h-[32rem] overflow-auto rounded-md border border-border bg-background p-4">
            <SimpleMarkdown text={restored.restored} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Ce texte contient de nouveau des données confidentielles : ne le recollez pas dans une IA.
          </p>
          {offerDocument && (
            <div className="mt-6 rounded-md border border-primary/40 bg-primary/5 p-4">
              <p className="text-sm">
                Cette réponse est un nouveau document. Vérifiez chaque donnée, complétez les champs manquants, puis
                téléchargez-le en Word.
              </p>
              <Button className="mt-3" disabled={busy} onClick={() => void prepareDocument()}>
                Compléter et exporter en Word
              </Button>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              onClick={() => void copyText(restored.restored, "Réponse copiée.")}
            >
              Copier
            </Button>
            <Button variant="outline" onClick={download}>Télécharger (.txt)</Button>
            <Button
              variant="ghost"
              onClick={() => {
                setStep("demande");
                setRestored(null);
              }}
            >
              Autre demande sur ce document
            </Button>
            <Button variant="ghost" onClick={reset}>Nouveau document</Button>
          </div>
        </section>
      )}

      {step === "document" && (
        <section aria-labelledby="document-title" className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <div className="rounded-lg border border-border bg-card p-6">
            <h2 id="document-title" className="font-display text-2xl font-semibold">Compléter le document</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Les données ci-dessous viennent de votre document d'origine. Gardez-les ou remplacez-les (par exemple
              pour un nouveau salarié). Rien de tout cela n'est envoyé à l'IA.
            </p>

            <label className="mt-4 block text-sm font-medium" htmlFor="doc-title">Titre du document</label>
            <Input id="doc-title" value={docTitle} onChange={(e) => setDocTitle(e.target.value)} className="mt-1" />

            {Object.keys(fields).length > 0 && (
              <fieldset className="mt-6">
                <legend className="text-sm font-semibold">
                  À compléter{missingFields > 0 ? ` (${missingFields} restant${missingFields > 1 ? "s" : ""})` : ""}
                </legend>
                {Object.keys(fields).map((desc, i) => (
                  <div key={desc} className="mt-3">
                    <label className="block text-sm" htmlFor={`field-${i}`}>{desc}</label>
                    <Input
                      id={`field-${i}`}
                      value={fields[desc] ?? ""}
                      onChange={(e) => setFields({ ...fields, [desc]: e.target.value })}
                      placeholder={`Laissé vide : ${BLANK} à remplir à la main`}
                      className="mt-1"
                    />
                  </div>
                ))}
              </fieldset>
            )}

            {labelValues.length > 0 && (
              <fieldset className="mt-6">
                <legend className="text-sm font-semibold">Données reprises du document d'origine</legend>
                {KIND_ORDER.filter((k) => labelValues.some((v) => v.kind === k)).map((kind) => (
                  <div key={kind} className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{KIND_LABELS[kind]}</p>
                    {labelValues
                      .filter((v) => v.kind === kind)
                      .map((v) => (
                        <div key={v.label} className="mt-1 flex items-center gap-2">
                          <label className="w-40 shrink-0 font-mono text-xs text-muted-foreground" htmlFor={`label-${v.label}`}>
                            [{v.label}]
                          </label>
                          <Input
                            id={`label-${v.label}`}
                            value={labelEdits[v.label] ?? ""}
                            onChange={(e) => setLabelEdits({ ...labelEdits, [v.label]: e.target.value })}
                          />
                          {labelEdits[v.label] !== v.value && (
                            <span className="text-xs text-primary" aria-label="Modifié">modifié</span>
                          )}
                        </div>
                      ))}
                  </div>
                ))}
              </fieldset>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <Button onClick={() => void downloadWord()}>Télécharger le Word</Button>
              <Button variant="ghost" onClick={() => setStep("restitution")}>Retour</Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Les propriétés du fichier Word ne contiennent aucun nom de personne (auteur : {orgName}).
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <h3 className="font-display text-lg font-semibold">Aperçu</h3>
            <div className="mt-3 max-h-[40rem] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-4 text-sm">
              {finalText}
            </div>
          </div>
        </section>
      )}
    </AppShell>
  );
}
