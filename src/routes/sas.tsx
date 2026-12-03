import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Coque } from "@/components/jm/Coque";
import { PanneauDocuments } from "@/components/jm/PanneauDocuments";
import { RelectureDocument } from "@/components/jm/RelectureDocument";
import { REVIEW_TARGET_S, duration, useRelecture } from "@/hooks/use-relecture";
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
  sasBrouillon,
  sasCopy,
  sasPrepareAsk,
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
import { prendreFichier } from "@/lib/depot";
import { ESPACE_RH_ACTIF, GMAIL_ACTIF } from "@/lib/fonctions-coupees";
import type { Kind } from "@/lib/pseudonymize";
import {
  DOC_TYPES,
  KIND_LABELS,
  KIND_ORDER,
  PROMPTS,
  SAS_ACCEPT,
  SAS_FORMATS_LABEL,
  cvRequestFor,
  promesseDepot,
  type DocType,
} from "@/lib/sas";

// Réglage d'entrée facultatif (espaces Contrats et Devis) : type de document et demande choisie.
// stocke : document stocké à ouvrir directement à l'étape « Demander à l'IA » (depuis l'explorateur).
type SasSearch = { type?: DocType; demande?: string; stocke?: string };

export const Route = createFileRoute("/sas")({
  validateSearch: (search: Record<string, unknown>): SasSearch => ({
    ...(typeof search["type"] === "string" && search["type"] in DOC_TYPES
      ? { type: search["type"] as DocType }
      : {}),
    ...(typeof search["demande"] === "string" && PROMPTS.some((p) => p.id === search["demande"])
      ? { demande: search["demande"] }
      : {}),
    ...(typeof search["stocke"] === "string" && /^[0-9a-f-]{36}$/i.test(search["stocke"])
      ? { stocke: search["stocke"] }
      : {}),
  }),
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Sas : utilisez l'IA sur vos documents sans exposer les noms de personnes ou d'entreprises.",
      },
    ],
  }),
  loader: async () => {
    const [stored, all, mail, gmail] = await Promise.all([
      sasListStored(),
      listCampaigns(),
      mailList(),
      getGmailStatus(),
    ]);
    // Campagnes en cours, pour traiter un CV selon le poste.
    const campaigns = all
      .filter((c) => c.status !== "Clôturée")
      .map((c) => ({ id: c.id, title: c.title, location: c.location }));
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

const MAX_LOT = 10;

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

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
    toast.error(
      "Copie refusée par le navigateur : sélectionnez le texte et copiez-le à la main (Ctrl+C).",
    );
  }
}

function SasPage() {
  const preset = Route.useSearch();
  const [step, setStep] = useState<Step>("depot");
  // Documents déjà rangés, pour la colonne de commandes (écran 5). Rechargés à chaque étape :
  // une validation ou un « enregistrer seulement » en ajoute un.
  const [documents, setDocuments] = useState<Awaited<ReturnType<typeof sasListStored>>>([]);
  useEffect(() => {
    void sasListStored()
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, [step]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const r = useRelecture(preset.type ?? "autre");
  const { preview, keep, manual, docType, setDocType } = r;
  // Plusieurs fichiers déposés ensemble (10 au plus) : relus l'un après l'autre.
  const [fileAttente, setFileAttente] = useState<File[]>([]);
  const [lot, setLot] = useState({ index: 0, total: 0 });
  const [taskStart, setTaskStart] = useState(0);
  const [reviewSeconds, setReviewSeconds] = useState(0);
  const [promptId, setPromptId] = useState<string>(preset.demande ?? "resume");
  const [request, setRequest] = useState("");
  // Contrôle commun avant envoi : mots de la demande signalés, et ceux confirmés non confidentiels.
  const [blocage, setBlocage] = useState<{ message: string; mots: string[] } | null>(null);
  const [motsVerifies, setMotsVerifies] = useState<string[]>([]);
  // Envoi préparé par le serveur, en attente de confirmation : ce qui va partir et vers où.
  const [envoiPrepare, setEnvoiPrepare] = useState<{
    approvalId: string;
    destination: string;
    horsDuPoste: boolean;
    request: string;
    consignes: string;
    message: string;
    caracteres: number;
    expireLe: string;
  } | null>(null);
  const [answer, setAnswer] = useState("");
  const [restored, setRestored] = useState<Restored | null>(null);
  const [taskSeconds, setTaskSeconds] = useState(0);
  const [labelValues, setLabelValues] = useState<LabelValue[]>([]);
  const [labelEdits, setLabelEdits] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [docTitle, setDocTitle] = useState("");
  const { orgName, iaLocale } = Route.useRouteContext();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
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

  // Écran 11 : le brouillon arrive vérifié depuis `/brouillon` (même guichet qu'un dépôt), il ne
  // reste qu'à le reprendre en relecture. La clé est relue une fois puis effacée.
  useEffect(() => {
    try {
      const brut = sessionStorage.getItem("jm:brouillon-preview");
      if (!brut) return;
      sessionStorage.removeItem("jm:brouillon-preview");
      const p = JSON.parse(brut) as Awaited<ReturnType<typeof sasBrouillon>>;
      // Le chronomètre part maintenant : sans cela il comptait depuis 1970.
      r.start(p, preset.type);
      setTaskStart(Date.now());
      setStep("relecture");
      setTimeout(() => reviewHeading.current?.focus(), 50);
    } catch {
      // Brouillon illisible : on laisse l'écran de dépôt, rien n'est perdu côté serveur.
    }
    // Reprise unique à l'ouverture de la page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prompts = useMemo(
    () => PROMPTS.filter((p) => (p.types as readonly string[]).includes(docType)),
    [docType],
  );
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
    r.clear();
    setAnswer("");
    setRestored(null);
    setStoredName(null);
    setStoredId(null);
    setBlocage(null);
    setMotsVerifies([]);
    setEnvoiPrepare(null);
    suivant();
  }

  // Document suivant de la file, s'il en reste.
  function suivant() {
    const [next, ...rest] = fileAttente;
    setFileAttente(rest);
    if (next) {
      setLot((l) => ({ ...l, index: l.index + 1 }));
      void receive(next);
    } else setLot({ index: 0, total: 0 });
  }

  // Dépôt de plusieurs fichiers : 10 au plus, relus un par un.
  function recevoirPlusieurs(list: FileList | null | undefined) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    if (files.length > MAX_LOT)
      toast.error(`${MAX_LOT} documents au plus à la fois : les ${MAX_LOT} premiers sont gardés.`);
    const lotFiles = files.slice(0, MAX_LOT);
    setFileAttente(lotFiles.slice(1));
    setLot({ index: 1, total: lotFiles.length });
    void receive(lotFiles[0]);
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
      // Ouvert depuis Contrats ou Devis : le type choisi l'emporte sur celui deviné.
      r.start(p, preset.type);
      setTaskStart(Date.now());
      setStep("relecture");
      setTimeout(() => reviewHeading.current?.focus(), 50);
    } catch (e) {
      toast.error(errorText(e, "Lecture du fichier impossible."));
    } finally {
      setBusy(false);
    }
  }

  // Fichier déposé sur l'écran « Anonymiser » de la maquette V2 : le parcours l'enchaîne ici,
  // une seule fois, sans redemander le fichier. Il n'a jamais quitté la mémoire du navigateur.
  const fichierRepris = useRef(false);
  useEffect(() => {
    if (fichierRepris.current) return;
    fichierRepris.current = true;
    const enAttente = prendreFichier();
    if (enAttente) void receive(enAttente);
    // `receive` change à chaque rendu : la reprise ne doit avoir lieu qu'à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function validate() {
    if (!preview) return;
    setBusy(true);
    try {
      const v = await sasValidate({
        data: { id: preview.id, keep, manual, docType, dismissed: r.dismissed },
      });
      setStoredId(v.storedId || null);
      setReviewSeconds(Math.round((Date.now() - r.reviewStart) / 1000));
      setStep("demande");
    } catch (e) {
      toast.error(errorText(e, "Validation impossible."));
    } finally {
      setBusy(false);
    }
  }

  // Même contrôle que l'envoi direct : le serveur vérifie la demande avant de rendre le texte à copier.
  async function copyForClaude(verifies = motsVerifies) {
    if (!request.trim()) {
      toast.error("Écrivez votre demande avant de copier.");
      return;
    }
    if (!storedId) return;
    try {
      const c = await sasCopy({ data: { documentId: storedId, request, motsVerifies: verifies } });
      if (c.statut === "bloque") {
        setBlocage({ message: c.message, mots: c.motsAVerifier });
        return;
      }
      setBlocage(null);
      await copyText(
        c.message,
        "Copié : collez-le dans Claude, puis revenez coller sa réponse ici.",
      );
    } catch (e) {
      toast.error(errorText(e, "Copie impossible."));
    }
  }

  function confirmerMot(mot: string) {
    const verifies = [...motsVerifies, mot];
    setMotsVerifies(verifies);
    const reste = (blocage?.mots ?? []).filter((m) => m !== mot);
    setBlocage(reste.length && blocage ? { ...blocage, mots: reste } : null);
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
    if (ESPACE_RH_ACTIF && step === "demande" && docType === "cv" && !campaignId && campaigns[0])
      void applyCampaign(campaigns[0].id);
  }, [step, docType, campaignId, campaigns]);

  // Toute modification de la demande invalide l'envoi préparé : il faudra le confirmer à nouveau.
  useEffect(() => {
    setEnvoiPrepare(null);
  }, [request]);

  // Étape 1 de l'envoi : le serveur contrôle et montre ce qui va partir, et vers où.
  async function prepareSend() {
    if (!storedId) return;
    setBusy(true);
    try {
      const p = await sasPrepareAsk({ data: { documentId: storedId, request, motsVerifies } });
      if (p.statut === "bloque") {
        setBlocage({ message: p.message, mots: p.motsAVerifier });
        return;
      }
      setBlocage(null);
      setEnvoiPrepare(p);
    } catch (e) {
      toast.error(errorText(e, "Préparation de l'envoi impossible."));
    } finally {
      setBusy(false);
    }
  }

  // Étape 2 : envoi confirmé ; la réponse revient avec les vrais noms.
  async function askNow() {
    if (!envoiPrepare) return;
    setBusy(true);
    try {
      const r = await sasAsk({ data: { approvalId: envoiPrepare.approvalId } });
      setEnvoiPrepare(null);
      if (r.statut === "bloque") {
        setBlocage({ message: r.message, mots: r.motsAVerifier });
        return;
      }
      setBlocage(null);
      setAnswer(r.answer);
      setRestored({
        restored: r.restored,
        replaced: r.replaced,
        unknown: r.unknown,
        alreadyClear: r.alreadyClear,
      });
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
      await sasStore({ data: { id: preview.id, keep, manual, docType, dismissed: r.dismissed } });
      toast.success("Document stocké. Retrouvez-le dans « Documents stockés ».");
      reset();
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
      const res = await mailAccept({ data: { id } });
      toast.success(res.message);
      if (res.kind === "sas" && res.pendingId) {
        // Le document est déjà lu et étiqueté côté serveur : on passe à sa relecture.
        const p = await sasPreview({ data: { id: res.pendingId, keep: [], manual: [] } });
        r.start(p);
        setStoredName(null);
        setTaskStart(Date.now());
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
      r.clear();
      setStoredName(doc.fileName);
      setStoredId(id);
      setBlocage(null);
      setEnvoiPrepare(null);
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
    if (
      !window.confirm(
        `Mettre « ${name} » à la corbeille ? Il sera supprimé définitivement dans 30 jours.`,
      )
    )
      return;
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
      const r = await sasRestore({
        data: { text: answer, documentId: storedId ?? undefined, request },
      });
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

  const finalText = useMemo(
    () => fillDocument(answer, labelEdits, fields),
    [answer, labelEdits, fields],
  );
  const missingFields = Object.values(fields).filter((v) => !v.trim()).length;

  async function downloadWord() {
    const left = remainingMarkers(finalText);
    if (left.labels.length) {
      toast.error(
        `Étiquettes inconnues encore présentes : ${left.labels.join(", ")}. Corrigez la réponse.`,
      );
      return;
    }
    try {
      const blob = await docxBlob(finalText, {
        title: docTitle || "Document",
        organisation: orgName,
      });
      saveBlob(blob, `${(docTitle || "Document").replace(/[\\/:*?"<>|]/g, "-")}.docx`);
      toast.success("Document Word téléchargé.");
    } catch (e) {
      toast.error(errorText(e, "Création du document Word impossible."));
    }
  }

  function download() {
    if (!restored) return;
    const blob = new Blob([restored.restored], { type: "text/plain;charset=utf-8" });
    saveBlob(
      blob,
      `${(preview?.fileName ?? storedName ?? "document").replace(/\.[^.]+$/, "")} - reponse IA.txt`,
    );
  }

  const stepIndex = step === "document" ? 3 : STEPS.findIndex((s) => s.id === step);
  const offerDocument = promptId in NEW_DOCUMENT_PROMPTS || placeholdersOf(answer).length > 0;

  return (
    <Coque
      commandes={
        <PanneauDocuments
          documents={documents}
          aVerifier={
            step === "relecture" && preview
              ? {
                  titre: preview.fileName,
                  dossier: DOC_TYPES[docType],
                  restants: preview.leaks.length,
                }
              : null
          }
        />
      }
      pastille={documents.length}
    >
      <p className="jm-bord__head">
        Pseudonymiser <span>· {STEPS[Math.max(0, stepIndex)]?.label}</span>
      </p>

      {step === "depot" && (
        <section aria-labelledby="depot-title" className="jm-fiche">
          <h2 id="depot-title" className="jm-fiche__titre">
            Déposer un document
          </h2>
          {busy ? (
            <div className="jm-traitement" role="status" aria-live="polite">
              <span className="jm-traitement__point" aria-hidden="true" />
              <p className="jm-traitement__titre">Lecture du document…</p>
              <ol className="jm-traitement__etapes">
                <li>Lecture</li>
                <li>Repérage</li>
                <li>Masquage</li>
                <li>Rangement</li>
              </ol>
              <p className="jm-traitement__note">
                Un scan passe par la reconnaissance de caractères, plus lente qu'un PDF déjà
                lisible. Aucune durée n'est annoncée à l'avance : c'est une mesure, pas une
                promesse.
              </p>
            </div>
          ) : (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                recevoirPlusieurs(e.dataTransfer.files);
              }}
              className="jm-drop jm-drop--fiche"
              data-survol={dragging}
            >
              <input
                type="file"
                accept={SAS_ACCEPT}
                multiple
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  recevoirPlusieurs(e.target.files);
                  e.target.value = "";
                }}
              />
              <span className="jm-drop__icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 15V4m0 0 4 4m-4-4L8 8M4 20h16"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <p className="jm-drop__titre">
                {busy
                  ? "Lecture et étiquetage… (un scan peut prendre quelques secondes par page)"
                  : `Déposez jusqu'à ${MAX_LOT} documents : PDF, Word, scan ou photo`}
              </p>
              <p className="jm-drop__sous">{promesseDepot(iaLocale)}</p>
              <span className="jm-drop__bouton">Parcourir les fichiers</span>
              <p className="jm-drop__formats">
                {SAS_FORMATS_LABEL} · {MAX_FILE_MB} Mo max
              </p>
            </label>
          )}
        </section>
      )}

      {GMAIL_ACTIF && step === "depot" && (
        <section aria-labelledby="mail-title" className="jm-fiche">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="mail-title" className="jm-fiche__titre">
              Reçus par e-mail{mail.length ? ` (${mail.length})` : ""}
            </h2>
            {gmailConfigured && (
              <button
                type="button"
                className="jm-btn jm-btn--clair"
                disabled={syncing}
                onClick={() => void syncMail()}
              >
                {syncing ? "Relève en cours…" : "Relever la boîte maintenant"}
              </button>
            )}
          </div>
          {!gmailConfigured ? (
            <p className="jm-fiche__aide">
              Boîte Gmail non configurée : l'administratrice la relie dans Paramètres › Boîte Gmail.
            </p>
          ) : mail.length === 0 ? (
            <p className="jm-fiche__aide">
              Aucune pièce jointe à importer. Les pièces jointes reçues sont proposées ici ; rien
              n'est importé sans votre accord.
            </p>
          ) : (
            <ul className="jm-liste--pieces">
              {mail.map((m) => (
                <li key={m.id} className="jm-piece">
                  <div className="jm-piece__corps">
                    <p className="jm-piece__nom">{m.fileName}</p>
                    <p className="jm-piece__meta">
                      {m.campaignTitle ? `CV pour « ${m.campaignTitle} »` : DOC_TYPES[m.docType]}
                      {m.fromAddress ? ` · de ${m.fromAddress}` : ""}
                      {m.receivedAt
                        ? ` · ${new Date(m.receivedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`
                        : ""}
                    </p>
                    {m.subject && <p className="jm-piece__meta">Objet : {m.subject}</p>}
                  </div>
                  <button
                    type="button"
                    className="jm-btn"
                    disabled={busy}
                    onClick={() => void acceptMail(m.id)}
                  >
                    {m.campaignId ? "Importer dans la campagne" : "Importer dans le Sas"}
                  </button>
                  <button
                    type="button"
                    className="jm-btn jm-btn--fantome"
                    onClick={() => void ignoreMail(m.id)}
                    aria-label={`Ignorer ${m.fileName}`}
                  >
                    Ignorer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {step === "depot" && (
        <section aria-labelledby="stockes-title" className="jm-fiche">
          <h2 id="stockes-title" className="jm-fiche__titre">
            Documents stockés
          </h2>
          {stored.length === 0 ? (
            <p className="jm-fiche__aide">
              Aucun document stocké. Pendant la relecture, « Stocker seulement » enregistre un
              document sans l'envoyer à l'IA.
            </p>
          ) : (
            <ul className="jm-liste--pieces">
              {stored.map((d) => (
                <li key={d.id} className="jm-piece">
                  <div className="jm-piece__corps">
                    <p className="jm-piece__nom">{d.fileName}</p>
                    <p className="jm-piece__meta">
                      {DOC_TYPES[d.docType]} ·{" "}
                      {new Date(d.createdAt).toLocaleString("fr-FR", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                      {d.author ? ` · ${d.author}` : ""}
                    </p>
                  </div>
                  <a
                    className="jm-btn jm-btn--clair"
                    href={`/api/sas-document/${d.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ouvrir le fichier
                  </a>
                  <button
                    type="button"
                    className="jm-btn"
                    disabled={busy}
                    onClick={() => void openStored(d.id)}
                  >
                    Demander à l'IA
                  </button>
                  <button
                    type="button"
                    className="jm-btn jm-btn--fantome"
                    onClick={() => void trashStored(d.id, d.fileName)}
                    aria-label={`Mettre ${d.fileName} à la corbeille`}
                  >
                    Supprimer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {step === "relecture" && preview && (
        <RelectureDocument r={r} headingRef={reviewHeading} position={lot}>
          {r.suspects.length > 0 && (
            <p className="mb-2 text-sm text-amber-900" role="status">
              {r.suspects.length === 1
                ? "1 mot à vérifier"
                : `${r.suspects.length} mots à vérifier`}{" "}
              avant de valider.
            </p>
          )}
          <Button
            className="w-full"
            disabled={busy || preview.leaks.length > 0 || r.suspects.length > 0}
            onClick={() => void validate()}
          >
            Valider et demander à l'IA
          </Button>
          <Button
            className="mt-2 w-full"
            variant="outline"
            disabled={busy || preview.leaks.length > 0 || r.suspects.length > 0}
            onClick={() => void storeOnly()}
          >
            Enregistrer seulement
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">
            Enregistre le fichier et sa version étiquetée dans la base, sans rien envoyer à l'IA.
            {fileAttente.length > 0
              ? ` Le document suivant s'ouvre ensuite (${fileAttente.length} en attente).`
              : ""}
          </p>
          <Button className="mt-2 w-full" variant="ghost" onClick={reset}>
            {fileAttente.length > 0 ? "Passer ce document" : "Abandonner ce document"}
          </Button>
          {fileAttente.length > 0 && (
            <Button
              className="mt-2 w-full"
              variant="ghost"
              onClick={() => {
                setFileAttente([]);
                setLot({ index: 0, total: 0 });
                toast.success("Documents en attente abandonnés : rien n'a été lu.");
              }}
            >
              {fileAttente.length > 1
                ? `Abandonner les ${fileAttente.length} documents en attente`
                : "Abandonner le document en attente"}
            </Button>
          )}
        </RelectureDocument>
      )}

      {step === "demande" && (
        <section aria-labelledby="demande-title" className="jm-fiche">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="demande-title" className="jm-fiche__titre">
              Demandez à l'IA
            </h2>
            {reviewSeconds > 0 ? (
              <p
                className={`rounded-md px-3 py-1 text-sm ${reviewSeconds <= REVIEW_TARGET_S ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}
              >
                Relu en {duration(reviewSeconds)}
              </p>
            ) : (
              <p className="rounded-md bg-secondary px-3 py-1 text-sm">
                Document stocké, déjà relu
              </p>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Seuls votre demande et le texte étiqueté sont envoyés. Les vrais noms sont remis
            automatiquement dans la réponse.
          </p>
          <label className="mt-4 block text-sm font-medium" htmlFor="prompt">
            Demande prête à l'emploi
          </label>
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
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {ESPACE_RH_ACTIF && docType === "cv" && (
            <div className="mt-4 rounded-md border border-border p-3">
              <label className="block text-sm font-medium" htmlFor="campaign">
                Campagne de recrutement
              </label>
              {campaigns.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Aucune campagne en cours dans l'espace RH.
                </p>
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
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !storedId || !campaignId}
                    onClick={() => void addToCampaign()}
                  >
                    Ajouter ce CV à la campagne
                  </Button>
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                La demande reprend l'intitulé et les critères de la campagne. « Ajouter » fait
                entrer le CV dans l'espace RH, où il sera analysé avec les autres.
              </p>
            </div>
          )}
          <label className="mt-4 block text-sm font-medium" htmlFor="request">
            Votre demande (modifiable)
          </label>
          <Textarea
            id="request"
            rows={5}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            className="mt-1"
          />
          {envoiPrepare && (
            <div
              role="region"
              aria-labelledby="envoi-titre"
              className="mt-3 rounded-md border border-border bg-secondary/40 p-3 text-sm"
            >
              <h3 id="envoi-titre" className="font-medium">
                Vérifiez avant l'envoi
              </h3>
              <dl className="mt-2 grid gap-1 sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">Destination</dt>
                <dd
                  className={
                    envoiPrepare.horsDuPoste ? "font-medium text-amber-900" : "font-medium"
                  }
                >
                  {envoiPrepare.destination}
                </dd>
                <dt className="text-muted-foreground">Demande</dt>
                <dd className="whitespace-pre-wrap">{envoiPrepare.request}</dd>
                <dt className="text-muted-foreground">Document</dt>
                <dd>Version étiquetée validée</dd>
                <dt className="text-muted-foreground">Valable jusqu'à</dt>
                <dd>
                  {new Date(envoiPrepare.expireLe).toLocaleTimeString("fr-FR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </dd>
              </dl>
              {/* P1 : la personne voit le contenu complet qui partira, tel quel, et rien d'autre ne part. */}
              <p className="mt-3 font-medium" id="envoi-contenu">
                Contenu exact envoyé ({envoiPrepare.caracteres.toLocaleString("fr-FR")} caractères)
              </p>
              <pre
                aria-labelledby="envoi-contenu"
                tabIndex={0}
                className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded border border-border bg-background p-2 font-mono text-xs"
              >
                {envoiPrepare.message}
              </pre>
              <details className="mt-2">
                <summary className="cursor-pointer text-muted-foreground">
                  Consignes envoyées avec le message
                </summary>
                <pre className="mt-1 whitespace-pre-wrap rounded border border-border bg-background p-2 font-mono text-xs">
                  {envoiPrepare.consignes}
                </pre>
              </details>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void askNow()}>
                  {busy
                    ? "L'IA rédige sa réponse…"
                    : `Confirmer l'envoi (${envoiPrepare.horsDuPoste ? "hors du poste" : "sur ce poste"})`}
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => setEnvoiPrepare(null)}>
                  Annuler
                </Button>
              </div>
            </div>
          )}
          {blocage && (
            <div
              role="alert"
              className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
            >
              <p>{blocage.message}</p>
              {blocage.mots.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {blocage.mots.map((mot) => (
                    <li
                      key={mot}
                      className="flex items-center gap-2 rounded-md border border-amber-300 bg-white px-2 py-1"
                    >
                      <span className="font-medium">{mot}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => confirmerMot(mot)}
                        aria-label={`${mot} n'est pas confidentiel`}
                      >
                        Pas confidentiel
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs">
                Rien n'est parti. Corrigez la demande ou confirmez les mots, puis renvoyez.
              </p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              disabled={busy || !request.trim() || !storedId || envoiPrepare !== null}
              onClick={() => void prepareSend()}
            >
              Préparer l'envoi à l'IA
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
            {busy && (
              <span className="text-sm text-muted-foreground" aria-live="polite">
                Jusqu'à une minute pour un long document.
              </span>
            )}
          </div>

          <details className="mt-8 rounded-md border border-border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
              Utiliser plutôt mon propre Claude (copier-coller)
            </summary>
            <div className="border-t border-border p-3">
              <div className="flex flex-wrap gap-3">
                <Button variant="outline" disabled={busy} onClick={() => void copyForClaude()}>
                  1. Copier pour Claude
                </Button>
                <Button variant="outline" asChild>
                  <a href="https://claude.ai/new" target="_blank" rel="noreferrer">
                    2. Ouvrir Claude
                  </a>
                </Button>
              </div>
              <label className="mt-4 block text-sm font-medium" htmlFor="answer">
                3. Collez ici la réponse de Claude
              </label>
              <Textarea
                id="answer"
                rows={8}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="mt-1 font-mono text-xs"
              />
              <Button
                className="mt-3"
                variant="outline"
                disabled={busy || !answer.trim()}
                onClick={() => void restoreNames()}
              >
                Remettre les vrais noms
              </Button>
            </div>
          </details>
        </section>
      )}

      {step === "restitution" && restored && (
        <section aria-labelledby="restitution-title" className="jm-fiche">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="restitution-title" className="jm-fiche__titre">
              Réponse avec les vrais noms
            </h2>
            <p className="rounded-md bg-secondary px-3 py-1 text-sm">
              Tâche complète en {duration(taskSeconds)}
              {reviewSeconds > 0 ? ` · relecture ${duration(reviewSeconds)}` : ""}
            </p>
          </div>
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
            {restored.replaced} étiquette{restored.replaced > 1 ? "s" : ""} remplacée
            {restored.replaced > 1 ? "s" : ""}.
            {restored.unknown.length > 0 &&
              ` Inconnues (laissées telles quelles) : ${restored.unknown.join(", ")}.`}
          </p>
          <div className="mt-4 max-h-[32rem] overflow-auto rounded-md border border-border bg-background p-4">
            <SimpleMarkdown text={restored.restored} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Ce texte contient de nouveau des données confidentielles : ne le recollez pas dans une
            IA.
          </p>
          {offerDocument && (
            <div className="mt-6 rounded-md border border-primary/40 bg-primary/5 p-4">
              <p className="text-sm">
                Cette réponse est un nouveau document. Vérifiez chaque donnée, complétez les champs
                manquants, puis téléchargez-le en Word.
              </p>
              <Button className="mt-3" disabled={busy} onClick={() => void prepareDocument()}>
                Compléter et exporter en Word
              </Button>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => void copyText(restored.restored, "Réponse copiée.")}>
              Copier
            </Button>
            <Button variant="outline" onClick={download}>
              Télécharger (.txt)
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setStep("demande");
                setRestored(null);
              }}
            >
              Autre demande sur ce document
            </Button>
            <Button variant="ghost" onClick={reset}>
              {fileAttente.length > 0
                ? `Document suivant (${fileAttente.length} en attente)`
                : "Nouveau document"}
            </Button>
          </div>
        </section>
      )}

      {step === "document" && (
        <section
          aria-labelledby="document-title"
          className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.2fr]"
        >
          <div className="jm-carte">
            <h2 id="document-title" className="jm-fiche__titre">
              Compléter le document
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Les données ci-dessous viennent de votre document d'origine. Gardez-les ou
              remplacez-les (par exemple pour un nouveau salarié). Rien de tout cela n'est envoyé à
              l'IA.
            </p>

            <label className="mt-4 block text-sm font-medium" htmlFor="doc-title">
              Titre du document
            </label>
            <Input
              id="doc-title"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className="mt-1"
            />

            {Object.keys(fields).length > 0 && (
              <fieldset className="mt-6">
                <legend className="text-sm font-semibold">
                  À compléter
                  {missingFields > 0
                    ? ` (${missingFields} restant${missingFields > 1 ? "s" : ""})`
                    : ""}
                </legend>
                {Object.keys(fields).map((desc, i) => (
                  <div key={desc} className="mt-3">
                    <label className="block text-sm" htmlFor={`field-${i}`}>
                      {desc}
                    </label>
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
                <legend className="text-sm font-semibold">
                  Données reprises du document d'origine
                </legend>
                {KIND_ORDER.filter((k) => labelValues.some((v) => v.kind === k)).map((kind) => (
                  <div key={kind} className="mt-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {KIND_LABELS[kind]}
                    </p>
                    {labelValues
                      .filter((v) => v.kind === kind)
                      .map((v) => (
                        <div key={v.label} className="mt-1 flex items-center gap-2">
                          <label
                            className="w-40 shrink-0 font-mono text-xs text-muted-foreground"
                            htmlFor={`label-${v.label}`}
                          >
                            [{v.label}]
                          </label>
                          <Input
                            id={`label-${v.label}`}
                            value={labelEdits[v.label] ?? ""}
                            onChange={(e) =>
                              setLabelEdits({ ...labelEdits, [v.label]: e.target.value })
                            }
                          />
                          {labelEdits[v.label] !== v.value && (
                            <span className="text-xs text-primary" aria-label="Modifié">
                              modifié
                            </span>
                          )}
                        </div>
                      ))}
                  </div>
                ))}
              </fieldset>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <Button onClick={() => void downloadWord()}>Télécharger le Word</Button>
              <Button variant="ghost" onClick={() => setStep("restitution")}>
                Retour
              </Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Les propriétés du fichier Word ne contiennent aucun nom de personne (auteur :{" "}
              {orgName}).
            </p>
          </div>

          <div className="jm-carte">
            <h3 className="jm-carte__titre">Aperçu</h3>
            <div className="mt-3 max-h-[40rem] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-4 text-sm">
              {finalText}
            </div>
          </div>
        </section>
      )}
    </Coque>
  );
}
