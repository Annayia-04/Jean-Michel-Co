import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Coque } from "@/components/jm/Coque";
import { PanneauDocuments } from "@/components/jm/PanneauDocuments";
import { RelectureDocument } from "@/components/jm/RelectureDocument";
import { SimpleMarkdown } from "@/components/SimpleMarkdown";
import {
  assistantAddNote,
  assistantConversation,
  assistantConversations,
  assistantDecide,
  assistantDeleteConversation,
  assistantDeleteNote,
  assistantFeedback,
  assistantNotes,
  assistantPrepare,
  assistantRun,
} from "@/functions/assistant";
import { sasForget, sasListStored, sasReceive, sasStore } from "@/functions/sas";
import { useRelecture } from "@/hooks/use-relecture";
import { MAX_FILE_MB } from "@/lib/candidate-types";
import { KIND_LABELS, KIND_ORDER, SAS_ACCEPT } from "@/lib/sas";

// Jean Michel, l'assistant : on lui confie une tâche en langage courant.
// 1. la demande est pseudonymisée et montrée telle qu'elle partira ; la personne la valide ;
// 2. l'assistant enchaîne quelques étapes (documents relus, mails en attente, modèles) ;
// 3. il répond, et chaque action proposée attend un clic « Valider » ou « Refuser ».
// Mémoire : les conversations se reprennent, le carnet garde des consignes durables, et les
// retours « Utile » / « Pas utile » sont relus à chaque nouvelle demande.
export const Route = createFileRoute("/assistant")({
  loader: async () => {
    const [documents, conversations, notes] = await Promise.all([
      sasListStored(),
      assistantConversations(),
      assistantNotes(),
    ]);
    return { documents, conversations, notes };
  },
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Confiez une tâche à Jean Michel : vos noms sont masqués avant tout envoi, et rien n'est fait sans votre accord.",
      },
    ],
  }),
  component: Assistant,
});

type ManualTerm = { kind: "PERSONNE" | "ENTREPRISE" | "AUTRE"; value: string };
type Prepared = Awaited<ReturnType<typeof assistantPrepare>> & {
  original: string;
  manual: ManualTerm[];
};
type Result = Awaited<ReturnType<typeof assistantRun>>;
type ProposalState = Result["proposals"][number] & {
  statut: "attente" | "validee" | "refusee" | "encours";
};
type Feedback = "utile" | "pas_utile" | null;
type Joint = { id: string; fileName: string };
type Message =
  | { role: "personne"; text: string; documents: Joint[] }
  | {
      role: "assistant";
      messageId: string;
      text: string;
      steps: { outil: string; pensee: string }[];
      proposals: ProposalState[];
      feedback: Feedback;
      feedbackNote: string;
    };

const OUTILS: Record<string, string> = {
  lister_documents: "Consulte les documents rangés",
  lire_document: "Lit un document relu",
  lister_mails: "Regarde les pièces jointes reçues",
  lister_modeles: "Consulte les modèles de contrat",
  proposer_rangement: "Prépare un rangement",
  proposer_brouillon: "Prépare un brouillon",
  proposer_import_mail: "Prépare l'ouverture d'une pièce jointe",
  proposer_contrat: "Prépare un contrat depuis un modèle",
  proposer_note: "Propose une note pour son carnet",
};

// Documents joints à une même demande : 10 au plus, comme un dépôt groupé dans le Sas.
const MAX_JOINTS = 10;

const EXEMPLES = [
  "Quels documents ai-je rangés cette semaine ?",
  "Résume le dernier contrat de travail et ses points de vigilance",
  "Ai-je reçu des pièces jointes par e-mail ?",
];

function dateCourte(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Texte étiqueté avec les étiquettes surlignées : c'est exactement ce qui partira vers l'IA.
function Etiquete({ text }: { text: string }) {
  const parts = text.split(/(\[[A-Z_]+_\d+(?:_NOM)?\])/g);
  return (
    <>
      {parts.map((part, i) =>
        /^\[[A-Z_]+_\d+(?:_NOM)?\]$/.test(part) ? (
          <span key={i} className="jm-preuve__jeton">
            {part}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

// Retour sur une réponse : relu par l'assistant aux demandes suivantes pour s'ajuster.
function Retour({
  messageId,
  feedback,
  note,
  onChange,
}: {
  messageId: string;
  feedback: Feedback;
  note: string;
  onChange: (feedback: Feedback, note: string) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [brouillon, setBrouillon] = useState(note);
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(value: "utile" | "pas_utile", commentaire: string) {
    setEnvoi(true);
    try {
      await assistantFeedback({ data: { messageId, value, note: commentaire } });
      onChange(value, commentaire);
      setOuvert(false);
      toast.success("Merci : j'en tiendrai compte la prochaine fois.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Retour non enregistré.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="jm-assistant__retour">
      <div
        className="jm-assistant__retour-boutons"
        role="group"
        aria-label="Cette réponse vous a-t-elle aidé ?"
      >
        <button
          type="button"
          className="jm-btn jm-btn--clair"
          aria-pressed={feedback === "utile"}
          disabled={envoi}
          onClick={() => void envoyer("utile", "")}
        >
          Utile
        </button>
        <button
          type="button"
          className="jm-btn jm-btn--clair"
          aria-pressed={feedback === "pas_utile"}
          aria-expanded={ouvert}
          disabled={envoi}
          onClick={() => setOuvert((o) => !o)}
        >
          Pas utile
        </button>
        {feedback && !ouvert ? (
          <span className="jm-assistant__statut">
            {feedback === "utile" ? "Noté utile" : "Noté pas utile"}
          </span>
        ) : null}
      </div>
      {feedback === "pas_utile" && note && !ouvert ? (
        <p className="jm-fiche__aide">Votre remarque : {note}</p>
      ) : null}
      {ouvert ? (
        <form
          className="jm-assistant__ajout"
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer("pas_utile", brouillon.trim());
          }}
        >
          <label htmlFor={`retour-${messageId}`}>Qu'aurait-il fallu ?</label>
          <input
            id={`retour-${messageId}`}
            value={brouillon}
            maxLength={500}
            onChange={(e) => setBrouillon(e.target.value)}
            placeholder="Facultatif : plus court, citer le document…"
          />
          <button type="submit" className="jm-btn" disabled={envoi}>
            Envoyer
          </button>
        </form>
      ) : null}
    </div>
  );
}

function Assistant() {
  const { documents, conversations, notes } = Route.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const [texte, setTexte] = useState("");
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [etat, setEtat] = useState<"libre" | "preparation" | "travail">("libre");
  // Compteur pendant que l'assistant travaille : une attente longue se voit, l'écran n'est pas figé.
  const [depuis, setDepuis] = useState(0);
  useEffect(() => {
    if (etat !== "travail") return;
    const debut = Date.now();
    setDepuis(0);
    const t = setInterval(() => setDepuis(Math.round((Date.now() - debut) / 1000)), 1000);
    return () => clearInterval(t);
  }, [etat]);
  const [ajout, setAjout] = useState("");
  const [ajoutType, setAjoutType] = useState<ManualTerm["kind"]>("PERSONNE");
  const [note, setNote] = useState("");
  const champ = useRef<HTMLTextAreaElement>(null);
  const relecture = useRef<HTMLHeadingElement>(null);
  const fin = useRef<HTMLDivElement>(null);
  // Documents joints : relus sur place avec la relecture du Sas, sans quitter la page.
  const rel = useRelecture();
  const [joints, setJoints] = useState<Joint[]>([]);
  const [attente, setAttente] = useState<File[]>([]);
  const [lot, setLot] = useState({ index: 0, total: 0 });
  const [lecture, setLecture] = useState<string | null>(null);
  const [survol, setSurvol] = useState(false);
  const fichiers = useRef<HTMLInputElement>(null);
  const relectureDoc = useRef<HTMLHeadingElement>(null);
  // Vue simple par défaut : le détail du masquage s'ouvre à la demande, ou de lui-même s'il
  // reste un nom visible (contrôle de fuite).
  const [detail, setDetail] = useState(false);
  const idRelu = rel.preview?.id;
  useEffect(() => setDetail(false), [idRelu]);

  // Lecture d'un fichier : le texte est lu et étiqueté sur le serveur local, puis relu ici.
  async function lireFichier(file: File, rest: File[]) {
    setAttente(rest);
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      toast.error(`« ${file.name} » est trop lourd (${MAX_FILE_MB} Mo au plus).`);
      suivantFichier(rest);
      return;
    }
    setLecture(file.name);
    try {
      const form = new FormData();
      form.set("file", file);
      rel.start(await sasReceive({ data: form }));
      setTimeout(() => relectureDoc.current?.focus(), 50);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Lecture du fichier impossible.");
      suivantFichier(rest);
    } finally {
      setLecture(null);
    }
  }

  function suivantFichier(rest: File[] = attente) {
    const [next, ...others] = rest;
    if (next) {
      setLot((l) => ({ ...l, index: l.index + 1 }));
      void lireFichier(next, others);
    } else {
      setAttente([]);
      setLot({ index: 0, total: 0 });
      setTimeout(() => champ.current?.focus(), 50);
    }
  }

  function joindreFichiers(list: FileList | null | undefined) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const place = MAX_JOINTS - joints.length;
    if (place <= 0) {
      toast.error(`${MAX_JOINTS} documents joints au plus.`);
      return;
    }
    if (files.length > place) {
      toast.error(`${place} document(s) de plus au plus : les premiers sont gardés.`);
    }
    const choisis = files.slice(0, place);
    setLot({ index: 1, total: choisis.length });
    void lireFichier(choisis[0] as File, choisis.slice(1));
  }

  // Relecture validée : le document est rangé (comme « Enregistrer seulement ») puis joint.
  async function joindreRelu() {
    if (!rel.choices) return;
    setLecture(rel.preview?.fileName ?? "document");
    try {
      const stocke = await sasStore({ data: rel.choices });
      const r = { id: stocke.storedId, fileName: stocke.fileName };
      setJoints((j) => [...j, r]);
      rel.clear();
      toast.success(`« ${r.fileName} » est joint à votre demande et rangé dans Documents.`);
      void router.invalidate();
      suivantFichier();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Document non joint.");
    } finally {
      setLecture(null);
    }
  }

  function abandonnerRelu(tout = false) {
    if (rel.preview) void sasForget({ data: { id: rel.preview.id } });
    rel.clear();
    if (tout) suivantFichier([]);
    else suivantFichier();
  }

  function joindreRange(id: string) {
    const d = documents.find((x) => x.id === id);
    if (!d || joints.some((j) => j.id === id)) return;
    if (joints.length >= MAX_JOINTS) {
      toast.error(`${MAX_JOINTS} documents joints au plus.`);
      return;
    }
    setJoints((j) => [...j, { id: d.id, fileName: d.fileName }]);
  }

  async function preparer(demande: string, manual: ManualTerm[] = []) {
    const text = demande.trim();
    if (text.length < 3) return;
    setEtat("preparation");
    try {
      const p = await assistantPrepare({
        data: { text, conversationId, manual, documentIds: joints.map((j) => j.id) },
      });
      setPrepared({ ...p, original: text, manual });
      setTexte("");
      setTimeout(() => relecture.current?.focus(), 50);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Préparation impossible.");
    } finally {
      setEtat("libre");
    }
  }

  // Demande tapée sur l'accueil : reprise une seule fois, jamais écrite sur le disque.
  useEffect(() => {
    try {
      const brut = sessionStorage.getItem("jm:demande");
      if (!brut) return;
      sessionStorage.removeItem("jm:demande");
      void preparer(brut);
    } catch {
      // Stockage indisponible : la personne retape sa demande.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fin.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, prepared, etat]);

  function envoyer(event: FormEvent) {
    event.preventDefault();
    void preparer(texte);
  }

  // Un terme de plus à masquer : la demande est repréparée, l'ancienne validation est annulée.
  function masquer(term: ManualTerm) {
    if (!prepared) return;
    setAjout("");
    void preparer(prepared.original, [...prepared.manual, term]);
  }

  function modifier() {
    if (!prepared) return;
    // La validation est perdue : le texte changé devra être relu à nouveau.
    setTexte(prepared.original);
    setPrepared(null);
    setTimeout(() => champ.current?.focus(), 50);
  }

  async function valider() {
    if (!prepared) return;
    const { approvalId, original, documents: docs } = prepared;
    setPrepared(null);
    // Les documents joints partent avec cette demande : la suivante repart sans pièce jointe.
    setJoints([]);
    setMessages((m) => [...m, { role: "personne", text: original, documents: docs }]);
    setEtat("travail");
    try {
      const r = await assistantRun({ data: { approvalId } });
      setConversationId(r.conversationId);
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          messageId: r.messageId,
          text: r.answer,
          steps: r.steps,
          proposals: r.proposals.map((p) => ({ ...p, statut: "attente" })),
          feedback: null,
          feedbackNote: "",
        },
      ]);
      // La liste des conversations montre celle-ci en tête.
      void router.invalidate();
    } catch (error) {
      const message = error instanceof Error ? error.message : "L'assistant n'a pas pu répondre.";
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          messageId: "",
          text: `**Rien n'a été fait.** ${message}`,
          steps: [],
          proposals: [],
          feedback: null,
          feedbackNote: "",
        },
      ]);
    } finally {
      setEtat("libre");
      setTimeout(() => champ.current?.focus(), 50);
    }
  }

  function majProposition(id: string, statut: ProposalState["statut"]) {
    setMessages((m) =>
      m.map((msg) =>
        msg.role === "assistant"
          ? { ...msg, proposals: msg.proposals.map((p) => (p.id === id ? { ...p, statut } : p)) }
          : msg,
      ),
    );
  }

  function majRetour(messageId: string, feedback: Feedback, feedbackNote: string) {
    setMessages((m) =>
      m.map((msg) =>
        msg.role === "assistant" && msg.messageId === messageId
          ? { ...msg, feedback, feedbackNote }
          : msg,
      ),
    );
  }

  async function decider(p: ProposalState, accept: boolean) {
    majProposition(p.id, "encours");
    try {
      const r = await assistantDecide({ data: { id: p.id, accept } });
      majProposition(p.id, accept ? "validee" : "refusee");
      if (r.kind === "refusee") return;
      toast.success(r.message);
      // La colonne de droite et le carnet reflètent le changement.
      if (r.kind === "rangement" || r.kind === "note") void router.invalidate();
      if (r.kind === "sas") {
        // Même passage que le brouillon de l'écran 11 : le Sas ouvre directement la relecture.
        sessionStorage.setItem("jm:brouillon-preview", JSON.stringify(r.preview));
        void navigate({ to: "/sas" });
      } else if (r.kind === "contrat" && r.modeleId) {
        void navigate({ to: "/contrats/nouveau", search: { modele: r.modeleId } });
      }
    } catch (error) {
      majProposition(p.id, "attente");
      toast.error(error instanceof Error ? error.message : "Action impossible.");
    }
  }

  function nouvelle() {
    setConversationId(undefined);
    setMessages([]);
    setPrepared(null);
    setTexte("");
    setTimeout(() => champ.current?.focus(), 50);
  }

  async function reprendre(id: string) {
    try {
      const rows = await assistantConversation({ data: { id } });
      setPrepared(null);
      setConversationId(id);
      setMessages(
        rows.map((m) =>
          m.role === "personne"
            ? { role: "personne", text: m.text, documents: m.documents }
            : {
                role: "assistant",
                messageId: m.id,
                text: m.text,
                steps: m.steps,
                // Les actions proposées expirent : elles ne se reprennent pas.
                proposals: [],
                feedback: m.feedback,
                feedbackNote: m.feedbackNote ?? "",
              },
        ),
      );
      setTimeout(() => champ.current?.focus(), 50);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Conversation introuvable.");
    }
  }

  async function supprimerConversation(id: string) {
    if (!window.confirm("Supprimer définitivement cette conversation ?")) return;
    try {
      await assistantDeleteConversation({ data: { id } });
      if (id === conversationId) nouvelle();
      toast.success("Conversation supprimée.");
      void router.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Suppression impossible.");
    }
  }

  async function ajouterNote(event: FormEvent) {
    event.preventDefault();
    const text = note.trim();
    if (text.length < 5) return;
    try {
      await assistantAddNote({ data: { text } });
      setNote("");
      toast.success("Noté dans le carnet de l'assistant.");
      void router.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Note non enregistrée.");
    }
  }

  async function effacerNote(id: string) {
    try {
      await assistantDeleteNote({ data: { id } });
      toast.success("Note effacée.");
      void router.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Note non effacée.");
    }
  }

  const occupe = etat !== "libre";
  const conflit = (rel.preview?.leaks.length ?? 0) > 0;
  const vueDetail = rel.preview !== null && (detail || conflit);
  const resumeMasquage = KIND_ORDER.flatMap((k) => {
    const n = rel.preview?.groups.filter((g) => g.kind === k).length ?? 0;
    return n ? [`${KIND_LABELS[k]} (${n})`] : [];
  }).join(", ");
  const peutJoindre =
    !occupe &&
    prepared === null &&
    rel.preview === null &&
    lecture === null &&
    joints.length < MAX_JOINTS;

  return (
    <Coque commandes={<PanneauDocuments documents={documents} />} pastille={documents.length}>
      <p className="jm-bord__head">
        Assistant <span>· une tâche en langage courant, rien sans votre accord</span>
      </p>

      <div className="jm-assistant__memoire">
        <button
          type="button"
          className="jm-btn jm-btn--clair"
          disabled={occupe || (messages.length === 0 && !prepared)}
          onClick={nouvelle}
        >
          Nouvelle conversation
        </button>

        <details className="jm-assistant__tiroir">
          <summary>Conversations précédentes ({conversations.length})</summary>
          {conversations.length ? (
            <ul className="jm-assistant__liste">
              {conversations.map((c) => (
                <li key={c.id} data-active={c.id === conversationId || undefined}>
                  <span className="jm-assistant__liste-titre">{c.title}</span>
                  <span className="jm-assistant__liste-date">{dateCourte(c.updatedAt)}</span>
                  <button
                    type="button"
                    className="jm-btn jm-btn--clair"
                    disabled={occupe}
                    onClick={() => void reprendre(c.id)}
                  >
                    Reprendre
                  </button>
                  <button
                    type="button"
                    className="jm-btn jm-btn--fantome"
                    disabled={occupe}
                    aria-label={`Supprimer la conversation « ${c.title} »`}
                    onClick={() => void supprimerConversation(c.id)}
                  >
                    Supprimer
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="jm-fiche__aide">Aucune conversation gardée pour l'instant.</p>
          )}
        </details>

        <details className="jm-assistant__tiroir">
          <summary>Carnet de l'assistant ({notes.length})</summary>
          <p className="jm-fiche__aide">
            Ce que Jean Michel doit retenir d'une fois sur l'autre. Il relit ces notes, sans les
            noms, à chaque demande ; il peut en proposer, vous décidez.
          </p>
          {notes.length ? (
            <ul className="jm-assistant__liste">
              {notes.map((n) => (
                <li key={n.id}>
                  <span className="jm-assistant__liste-titre">{n.text}</span>
                  <button
                    type="button"
                    className="jm-btn jm-btn--fantome"
                    aria-label={`Effacer la note « ${n.text} »`}
                    onClick={() => void effacerNote(n.id)}
                  >
                    Effacer
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form className="jm-assistant__ajout" onSubmit={(e) => void ajouterNote(e)}>
            <label htmlFor="assistant-note">Ajouter une note</label>
            <input
              id="assistant-note"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Par exemple : réponses courtes, en liste"
            />
            <button
              type="submit"
              className="jm-btn jm-btn--clair"
              disabled={note.trim().length < 5}
            >
              Ajouter
            </button>
          </form>
        </details>
      </div>

      <div className="jm-assistant" aria-live="polite">
        {messages.length === 0 && !prepared && etat === "libre" ? (
          <section className="jm-carte" aria-labelledby="assistant-intro">
            <h2 id="assistant-intro" className="jm-fiche__titre">
              Que puis-je faire pour vous ?
            </h2>
            <p className="jm-fiche__aide">
              Je lis vos documents déjà relus, je regarde les pièces jointes reçues et les modèles
              de contrat, puis je vous réponds ou je vous propose des actions. Votre demande vous
              est montrée sans les noms avant de partir.
            </p>
            <div className="jm-chips" role="group" aria-label="Exemples de demande">
              {EXEMPLES.map((e) => (
                <button key={e} type="button" className="jm-chip" onClick={() => void preparer(e)}>
                  {e}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {messages.map((msg, i) =>
          msg.role === "personne" ? (
            <div key={i} className="jm-assistant__personne">
              <span className="jm-sr">Vous : </span>
              {msg.text}
              {msg.documents.length ? (
                <ul className="jm-assistant__joints-message" aria-label="Documents joints">
                  {msg.documents.map((d) => (
                    <li key={d.id}>📎 {d.fileName}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <article key={i} className="jm-assistant__reponse" aria-label="Réponse de Jean Michel">
              {msg.steps.length ? (
                <ol className="jm-assistant__etapes" aria-label="Étapes suivies">
                  {msg.steps.map((s, j) => (
                    <li key={j}>
                      <b>{OUTILS[s.outil] ?? s.outil}</b>
                      {s.pensee ? <span> · {s.pensee}</span> : null}
                    </li>
                  ))}
                </ol>
              ) : null}
              <div className="jm-assistant__texte">
                <SimpleMarkdown text={msg.text} />
              </div>
              {msg.proposals.map((p) => (
                <div key={p.id} className="jm-assistant__action" data-statut={p.statut}>
                  <p>{p.title}</p>
                  {p.statut === "attente" || p.statut === "encours" ? (
                    <div className="jm-fiche__actions">
                      <button
                        type="button"
                        className="jm-btn"
                        disabled={p.statut === "encours"}
                        onClick={() => void decider(p, true)}
                      >
                        Valider
                      </button>
                      <button
                        type="button"
                        className="jm-btn jm-btn--clair"
                        disabled={p.statut === "encours"}
                        onClick={() => void decider(p, false)}
                      >
                        Refuser
                      </button>
                    </div>
                  ) : (
                    <p className="jm-assistant__statut">
                      {p.statut === "validee" ? "Validée" : "Refusée"}
                    </p>
                  )}
                </div>
              ))}
              {msg.messageId ? (
                <Retour
                  messageId={msg.messageId}
                  feedback={msg.feedback}
                  note={msg.feedbackNote}
                  onChange={(f, n) => majRetour(msg.messageId, f, n)}
                />
              ) : null}
            </article>
          ),
        )}

        {prepared ? (
          <section className="jm-carte jm-assistant__relecture" aria-labelledby="ce-qui-part">
            <h2 id="ce-qui-part" className="jm-fiche__titre" tabIndex={-1} ref={relecture}>
              Voici ce qui partira vers l'IA
            </h2>
            <p className="jm-assistant__etiquete">
              <Etiquete text={prepared.labeled} />
            </p>
            {prepared.replacements.length ? (
              <ul className="jm-assistant__masques" aria-label="Noms masqués">
                {prepared.replacements.map((r) => (
                  <li key={r.label}>
                    <span className="jm-preuve__jeton">[{r.label}]</span> {r.original}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="jm-fiche__aide">Aucun nom repéré dans votre demande.</p>
            )}
            {prepared.documents.length ? (
              <div>
                <p className="jm-fiche__aide">
                  Documents joints : leur version relue dans le Sas, sans les noms, part avec la
                  demande. Les fichiers eux-mêmes ne partent jamais.
                </p>
                <ul className="jm-assistant__joints-message" aria-label="Documents joints">
                  {prepared.documents.map((d) => (
                    <li key={d.id}>📎 {d.fileName}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {conversationId ? (
              <p className="jm-fiche__aide">
                Jean Michel relira aussi la fin de cette conversation, son carnet et vos retours,
                toujours sans les noms.
              </p>
            ) : null}
            {prepared.suspects.length ? (
              <div className="jm-assistant__suspects">
                <p className="jm-fiche__aide">
                  Mots à vérifier : s'il s'agit d'un nom, masquez-le avant l'envoi.
                </p>
                <ul aria-label="Mots à vérifier">
                  {prepared.suspects.map((mot) => (
                    <li key={mot}>
                      <span>{mot}</span>
                      <button
                        type="button"
                        className="jm-btn jm-btn--clair"
                        onClick={() => masquer({ kind: "PERSONNE", value: mot })}
                      >
                        Personne
                      </button>
                      <button
                        type="button"
                        className="jm-btn jm-btn--clair"
                        onClick={() => masquer({ kind: "ENTREPRISE", value: mot })}
                      >
                        Entreprise
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <form
              className="jm-assistant__ajout"
              onSubmit={(e) => {
                e.preventDefault();
                const value = ajout.trim();
                if (value.length >= 2) masquer({ kind: ajoutType, value });
              }}
            >
              <label htmlFor="assistant-ajout">Masquer aussi</label>
              <input
                id="assistant-ajout"
                value={ajout}
                onChange={(e) => setAjout(e.target.value)}
                placeholder="Un nom resté lisible"
              />
              <select
                aria-label="Type du terme à masquer"
                value={ajoutType}
                onChange={(e) => setAjoutType(e.target.value as ManualTerm["kind"])}
              >
                <option value="PERSONNE">Personne</option>
                <option value="ENTREPRISE">Entreprise</option>
                <option value="AUTRE">Autre</option>
              </select>
              <button
                type="submit"
                className="jm-btn jm-btn--clair"
                disabled={ajout.trim().length < 2}
              >
                Masquer
              </button>
            </form>
            <div className="jm-fiche__actions">
              <button type="button" className="jm-btn" onClick={() => void valider()}>
                Valider et envoyer
              </button>
              <button type="button" className="jm-btn jm-btn--clair" onClick={modifier}>
                Modifier
              </button>
            </div>
          </section>
        ) : null}

        {etat !== "libre" ? (
          <p className="jm-assistant__attente" role="status">
            {etat === "preparation"
              ? "Je masque les noms de votre demande…"
              : `Jean Michel travaille… ${depuis} s${depuis >= 30 ? " · avec de longs documents, cela peut prendre jusqu'à deux minutes et demie" : ""}`}
          </p>
        ) : null}
        <div ref={fin} />
      </div>

      {lecture ? (
        <p className="jm-assistant__attente" role="status">
          Lecture et masquage de « {lecture} »…
        </p>
      ) : null}

      {rel.preview && !vueDetail ? (
        <section className="jm-carte jm-assistant__express" aria-labelledby="relecture-title">
          <h2 id="relecture-title" ref={relectureDoc} tabIndex={-1} className="jm-fiche__titre">
            Masquage prêt
            {lot.total > 1 ? ` · document ${lot.index} sur ${lot.total}` : ""}
          </h2>
          <p className="jm-assistant__express-fichier">📎 {rel.preview.fileName}</p>
          <p className="jm-fiche__aide">
            {resumeMasquage
              ? `Masqués : ${resumeMasquage}.`
              : "Aucun nom ni coordonnée repéré dans ce document."}{" "}
            Aucun nom connu ne reste visible.
          </p>
          {rel.preview.ocr ? (
            <p className="jm-assistant__express-alerte">
              Document scanné : une lettre mal lue peut laisser passer un nom. Un coup d'œil au
              détail est conseillé.
            </p>
          ) : null}
          {rel.suspects.length ? (
            <p className="jm-fiche__aide">
              Mots restés lisibles, à vérifier si l'un d'eux est un nom :{" "}
              {rel.suspects.slice(0, 8).join(", ")}
              {rel.suspects.length > 8 ? "…" : ""}
            </p>
          ) : null}
          <div className="jm-fiche__actions">
            <button
              type="button"
              className="jm-btn"
              disabled={lecture !== null}
              onClick={() => void joindreRelu()}
            >
              Valider le masquage
            </button>
            <button type="button" className="jm-btn jm-btn--clair" onClick={() => setDetail(true)}>
              Voir le détail
            </button>
            <button
              type="button"
              className="jm-btn jm-btn--fantome"
              onClick={() => abandonnerRelu()}
            >
              {attente.length ? "Passer ce document" : "Ne pas joindre"}
            </button>
            {attente.length ? (
              <button
                type="button"
                className="jm-btn jm-btn--fantome"
                onClick={() => abandonnerRelu(true)}
              >
                {attente.length > 1
                  ? `Abandonner celui-ci et les ${attente.length} en attente`
                  : "Abandonner celui-ci et le suivant"}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {vueDetail ? (
        <RelectureDocument r={rel} headingRef={relectureDoc} position={lot}>
          <button
            type="button"
            className="jm-btn"
            style={{ width: "100%" }}
            disabled={lecture !== null || (rel.preview?.leaks.length ?? 0) > 0}
            onClick={() => void joindreRelu()}
          >
            Valider le masquage
          </button>
          <p className="mt-1 text-xs text-muted-foreground">
            Le document relu est rangé dans Documents et joint à votre demande. Rien ne part vers
            l'IA avant que vous validiez la demande.
            {attente.length ? ` Le suivant s'ouvre ensuite (${attente.length} en attente).` : ""}
          </p>
          <button
            type="button"
            className="jm-btn jm-btn--fantome mt-2"
            style={{ width: "100%" }}
            onClick={() => abandonnerRelu()}
          >
            {attente.length ? "Passer ce document" : "Ne pas joindre ce document"}
          </button>
          {attente.length ? (
            <button
              type="button"
              className="jm-btn jm-btn--fantome mt-2"
              style={{ width: "100%" }}
              onClick={() => abandonnerRelu(true)}
            >
              {attente.length > 1
                ? `Abandonner celui-ci et les ${attente.length} en attente`
                : "Abandonner celui-ci et le suivant"}
            </button>
          ) : null}
          {!conflit ? (
            <button
              type="button"
              className="jm-btn jm-btn--fantome mt-2"
              style={{ width: "100%" }}
              onClick={() => setDetail(false)}
            >
              Revenir à la vue simple
            </button>
          ) : null}
        </RelectureDocument>
      ) : null}

      <form
        className="jm-composer jm-assistant__saisie"
        onSubmit={envoyer}
        autoComplete="off"
        data-survol={survol}
        onDragOver={(e) => {
          if (!peutJoindre) return;
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          if (!peutJoindre) return;
          e.preventDefault();
          setSurvol(false);
          joindreFichiers(e.dataTransfer.files);
        }}
      >
        <label className="jm-composer__label" htmlFor="assistant-demande">
          Votre demande
        </label>
        {joints.length ? (
          <ul className="jm-assistant__joints" aria-label="Documents joints à la demande">
            {joints.map((j) => (
              <li key={j.id}>
                <span>📎 {j.fileName}</span>
                <button
                  type="button"
                  disabled={prepared !== null || etat !== "libre"}
                  aria-label={`Retirer ${j.fileName} de la demande`}
                  onClick={() => setJoints((all) => all.filter((x) => x.id !== j.id))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="jm-assistant__joindre">
          <input
            ref={fichiers}
            id="assistant-fichiers"
            type="file"
            multiple
            accept={SAS_ACCEPT}
            className="jm-sr"
            tabIndex={-1}
            onChange={(e) => {
              joindreFichiers(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="jm-btn jm-btn--clair"
            disabled={!peutJoindre}
            onClick={() => fichiers.current?.click()}
          >
            📎 Joindre des documents
          </button>
          {documents.length ? (
            <select
              aria-label="Joindre un document déjà rangé"
              value=""
              disabled={!peutJoindre}
              onChange={(e) => joindreRange(e.target.value)}
            >
              <option value="">Ou un document déjà rangé…</option>
              {documents
                .filter((d) => !joints.some((j) => j.id === d.id))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fileName}
                  </option>
                ))}
            </select>
          ) : null}
          <span className="jm-assistant__joindre-aide">
            {joints.length}/{MAX_JOINTS} · glisser-déposer possible
          </span>
        </div>
        <div className="jm-line-row">
          <textarea
            id="assistant-demande"
            ref={champ}
            rows={2}
            value={texte}
            disabled={etat !== "libre" || prepared !== null}
            placeholder="Par exemple : prépare un avenant de passage en CDI pour le dernier contrat rangé"
            onChange={(e) => setTexte(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void preparer(texte);
              }
            }}
          />
          <button
            type="submit"
            className="jm-send"
            disabled={!texte.trim() || etat !== "libre" || prepared !== null}
          >
            <span className="jm-sr">Préparer l'envoi</span>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M9 14V4m0 0-4 4m4-4 4 4"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </form>
    </Coque>
  );
}
