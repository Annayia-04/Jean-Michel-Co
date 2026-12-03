import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Avatar,
  BarreConversations,
  Etiquete,
  Fenetre,
  MessageAssistant,
  MessagePersonne,
  type Feedback,
  type Joint,
} from "@/components/jm/AssistantUI";
import { Coque } from "@/components/jm/Coque";
import { RelectureDocument } from "@/components/jm/RelectureDocument";
import { CarteTache, PlanTriDetail } from "@/components/jm/TacheTri";
import {
  assistantAddNote,
  assistantConversation,
  assistantConversations,
  assistantDecide,
  assistantDeleteConversation,
  assistantDeleteNote,
  assistantNotes,
  assistantPrepare,
  assistantRun,
} from "@/functions/assistant";
import { sasForget, sasListStored, sasReceive, sasStore } from "@/functions/sas";
import { dicterDemande } from "@/functions/instructions";
import { enregistrementVersWav } from "@/lib/audio-wav";
import { useRelecture } from "@/hooks/use-relecture";
import { dictationUnavailableReason, useVoiceRecorder } from "@/hooks/use-voice-recorder";
import { reprendreFichiers } from "@/lib/fichiers-en-attente";
import { MAX_FILE_MB } from "@/lib/candidate-types";
import { KIND_LABELS, KIND_ORDER, SAS_ACCEPT } from "@/lib/sas";

// Jean Michel, l'assistant : on lui confie une tâche en langage courant.
// 1. la demande est pseudonymisée et montrée telle qu'elle partira ; la personne la valide ;
// 2. l'assistant enchaîne quelques étapes (documents relus, mails en attente, modèles) ;
// 3. il répond, et chaque action proposée attend un clic « Valider » ou « Refuser ».
// Mémoire : les conversations se reprennent, le carnet garde des consignes durables, et les
// retours « Utile » / « Pas utile » sont relus à chaque nouvelle demande.
// Présentation : celle d'un fil de discussion habituel (conversations à gauche, fil centré,
// saisie en bas) ; les validations apparaissent en cartes juste au-dessus de la saisie.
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
          "Confiez une tâche à Jean Michel : vos documents sont pseudonymisés (noms remplacés par des étiquettes) avant tout envoi, et rien n'est fait sans votre accord.",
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
      // Tâche longue lancée depuis ce message (tri de CV) : son avancement s'affiche dessous.
      taskId?: string | null;
    };

// Documents joints à une même demande : 10 au plus, comme un dépôt groupé dans le Sas.
const MAX_JOINTS = 10;

const EXEMPLES = [
  "Quels documents ai-je rangés cette semaine ?",
  "Résume le dernier contrat de travail et ses points de vigilance",
  "Ai-je reçu des pièces jointes par e-mail ?",
];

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
  // Dictée : transcrite sur ce poste (Whisper local) ; la transcription en ligne est coupée (P2).
  const [dictee, setDictee] = useState<"idle" | "transcription" | "erreur">("idle");
  const champDemande = useRef<HTMLTextAreaElement | null>(null);
  const dicteeEnCours = useRef(false);

  const micro = useVoiceRecorder({
    onRecorded: (fichier) => void transcrire(fichier),
    onError: (message) => {
      setDictee("erreur");
      toast.error(message);
    },
  });

  async function transcrire(fichier: File) {
    setDictee("transcription");
    try {
      // Le serveur ne sait pas décoder l'opus du micro : le navigateur le convertit d'abord en
      // WAV 16 kHz, que Whisper lit directement.
      const wav = await enregistrementVersWav(fichier);
      const envoi = new FormData();
      envoi.append("audio", new File([wav], "dictee.wav", { type: "audio/wav" }));
      envoi.append("moteur", "local");
      const { text } = await dicterDemande({ data: envoi });
      // On ajoute à la demande en cours plutôt que de l'écraser : on dicte souvent après avoir tapé.
      setTexte((actuel) => (actuel.trim() ? `${actuel.trim()} ${text}` : text));
      setDictee("idle");
      champDemande.current?.focus();
    } catch (erreur) {
      setDictee("erreur");
      toast.error(erreur instanceof Error ? erreur.message : "La transcription a échoué.");
    }
  }
  dicteeEnCours.current =
    micro.status === "recording" || micro.status === "starting" || dictee === "transcription";
  const [survol, setSurvol] = useState(false);
  const fichiers = useRef<HTMLInputElement>(null);
  const relectureDoc = useRef<HTMLHeadingElement>(null);
  // Vue simple par défaut : le détail du masquage s'ouvre à la demande, ou de lui-même s'il
  // reste un nom visible (contrôle de fuite).
  const [detail, setDetail] = useState(false);
  const idRelu = rel.preview?.id;
  useEffect(() => setDetail(false), [idRelu]);
  // Barre des conversations, carnet et menu « + ».
  const [barre, setBarre] = useState(true);
  const [carnet, setCarnet] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const etroit = () => window.matchMedia("(max-width: 900px)").matches;
  // Petit écran : la barre des conversations commence repliée.
  useEffect(() => {
    if (etroit()) setBarre(false);
  }, []);
  function fermerBarreSiEtroit() {
    if (etroit()) setBarre(false);
  }
  // Le menu « + » se ferme au clic ailleurs ou avec Échap.
  useEffect(() => {
    if (!menu) return;
    const clic = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("mousedown", clic);
    document.addEventListener("keydown", touche);
    return () => {
      document.removeEventListener("mousedown", clic);
      document.removeEventListener("keydown", touche);
    };
  }, [menu]);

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

  function joindreFichiers(list: FileList | File[] | null | undefined) {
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

  async function preparer(demande: string, manual: ManualTerm[] = [], motsVerifies: string[] = []) {
    const text = demande.trim();
    if (text.length < 3) return;
    // Pas d'envoi pendant une dictée : la fin de la phrase n'est pas encore dans la demande.
    if (dicteeEnCours.current) {
      toast.info("Terminez d'abord la dictée : la demande partira ensuite.");
      return;
    }
    setEtat("preparation");
    try {
      const p = await assistantPrepare({
        data: { text, conversationId, manual, documentIds: joints.map((j) => j.id), motsVerifies },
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

  // Demande tapée et fichiers posés sur l'accueil : repris une seule fois, jamais écrits sur le disque.
  // Avec des fichiers, leur relecture passe d'abord ; la demande attend dans la saisie.
  useEffect(() => {
    const deposes = reprendreFichiers();
    if (deposes.length) joindreFichiers(deposes);
    try {
      const brut = sessionStorage.getItem("jm:demande");
      if (!brut) return;
      sessionStorage.removeItem("jm:demande");
      if (deposes.length) setTexte(brut);
      else void preparer(brut);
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
    void preparer(prepared.original, [...prepared.manual, term], prepared.motsVerifies);
  }

  // Mot signalé confirmé « pas confidentiel » : la demande est repréparée (nouvelle validation).
  function pasConfidentiel(mot: string) {
    if (!prepared) return;
    void preparer(prepared.original, prepared.manual, [...prepared.motsVerifies, mot]);
  }

  function modifier() {
    if (!prepared) return;
    // La validation est perdue : le texte changé devra être relu à nouveau.
    setTexte(prepared.original);
    setPrepared(null);
    setTimeout(() => champ.current?.focus(), 50);
  }

  async function valider() {
    if (!prepared || dicteeEnCours.current) return;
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
      if (r.kind === "tache") {
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            messageId: r.messageId,
            text: r.message,
            steps: [],
            proposals: [],
            feedback: null,
            feedbackNote: "",
            taskId: r.taskId,
          },
        ]);
        return;
      }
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
                taskId: m.taskId,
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
  const vide = messages.length === 0 && !prepared && etat === "libre";
  // Accueil centré seulement tant que rien n'est en cours (relecture d'un document comprise).
  const accueil = vide && !rel.preview && !lecture;
  const titreConversation = conversations.find((c) => c.id === conversationId)?.title;
  const rangesDispo = documents.filter((d) => !joints.some((j) => j.id === d.id));

  // Zone de saisie qui grandit avec le texte (jusqu'à environ 8 lignes).
  useEffect(() => {
    const t = champ.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 220)}px`;
  }, [texte]);

  return (
    <Coque>
      <div className="jmc" data-barre={barre ? "ouverte" : "fermee"}>
        <BarreConversations
          conversations={conversations}
          actif={conversationId}
          occupe={occupe}
          notes={notes.length}
          onNouvelle={() => {
            nouvelle();
            fermerBarreSiEtroit();
          }}
          onReprendre={(id) => {
            void reprendre(id);
            fermerBarreSiEtroit();
          }}
          onSupprimer={(id) => void supprimerConversation(id)}
          onCarnet={() => setCarnet(true)}
        />

        <section
          className="jmc-fil"
          data-vide={accueil}
          aria-label="Discussion avec Jean Michel"
          onDragOver={(e) => {
            if (!peutJoindre || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setSurvol(false);
          }}
          onDrop={(e) => {
            if (!peutJoindre) return;
            e.preventDefault();
            setSurvol(false);
            joindreFichiers(e.dataTransfer.files);
          }}
        >
          <header className="jmc-tete">
            <button
              type="button"
              className="jmc-icone"
              aria-label={barre ? "Masquer les conversations" : "Afficher les conversations"}
              aria-expanded={barre}
              title="Conversations"
              onClick={() => setBarre((b) => !b)}
            >
              ☰
            </button>
            <p className="jmc-tete__titre">{titreConversation ?? "Jean Michel"}</p>
            {messages.length || prepared ? (
              <button
                type="button"
                className="jmc-icone"
                aria-label="Nouvelle conversation"
                title="Nouvelle conversation"
                disabled={occupe}
                onClick={nouvelle}
              >
                ＋
              </button>
            ) : null}
          </header>

          {survol ? (
            <div className="jmc-depot" aria-hidden="true">
              <p>Déposez vos documents</p>
              <span>Ils seront relus et masqués avant de rejoindre votre demande.</span>
            </div>
          ) : null}

          <div className="jmc-defile" aria-live="polite">
            <div className="jmc-colonne">
              {accueil ? (
                <div className="jmc-accueil">
                  <Avatar />
                  <h1>Que puis-je faire pour vous ?</h1>
                  <p>
                    Je lis vos documents relus, les pièces jointes reçues et les modèles de contrat.
                    Vos noms sont remplacés par des étiquettes avant tout envoi (pseudonymisation),
                    et rien n'est fait sans votre accord.
                  </p>
                </div>
              ) : null}

              {messages.map((msg, i) =>
                msg.role === "personne" ? (
                  <MessagePersonne key={i} text={msg.text} documents={msg.documents} />
                ) : (
                  <MessageAssistant
                    key={i}
                    text={msg.text}
                    steps={msg.steps}
                    messageId={msg.messageId}
                    feedback={msg.feedback}
                    feedbackNote={msg.feedbackNote}
                    onFeedback={(f, n) => majRetour(msg.messageId, f, n)}
                  >
                    {msg.proposals.map((p) => (
                      <div
                        key={p.id}
                        className="jmc-action"
                        data-statut={p.statut}
                        data-plan={p.plan ? true : undefined}
                      >
                        <p>{p.title}</p>
                        {p.plan && p.statut !== "validee" ? <PlanTriDetail plan={p.plan} /> : null}
                        {p.statut === "attente" || p.statut === "encours" ? (
                          <div className="jmc-boutons">
                            <button
                              type="button"
                              className="jm-btn"
                              disabled={p.statut === "encours"}
                              onClick={() => void decider(p, true)}
                            >
                              {p.plan ? "Lancer le tri" : "Valider"}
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
                          <p className="jmc-action__statut">
                            {p.statut === "validee" ? "✓ Validée" : "Refusée"}
                          </p>
                        )}
                      </div>
                    ))}
                    {msg.taskId ? <CarteTache id={msg.taskId} /> : null}
                  </MessageAssistant>
                ),
              )}

              {etat === "travail" ? (
                <div className="jmc-msg jmc-msg--jm" role="status">
                  <Avatar />
                  <p className="jmc-attente">
                    <span className="jmc-points" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    Jean Michel travaille… {depuis} s
                    {depuis >= 30 ? (
                      <span className="jmc-attente__note">
                        Avec de longs documents, cela peut prendre jusqu'à deux minutes et demie.
                      </span>
                    ) : null}
                  </p>
                </div>
              ) : null}
              <div ref={fin} />
            </div>
          </div>

          <div className="jmc-bas">
            <div className="jmc-colonne">
              {lecture ? (
                <p className="jmc-statut" role="status">
                  <span className="jmc-points" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  Lecture et masquage de « {lecture} »…
                </p>
              ) : null}
              {etat === "preparation" ? (
                <p className="jmc-statut" role="status">
                  <span className="jmc-points" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  Je masque les noms de votre demande…
                </p>
              ) : null}

              {rel.preview && !vueDetail ? (
                <section className="jmc-carte" aria-labelledby="relecture-title">
                  <h2 id="relecture-title" ref={relectureDoc} tabIndex={-1}>
                    Masquage prêt
                    {lot.total > 1 ? ` · document ${lot.index} sur ${lot.total}` : ""}
                  </h2>
                  <p className="jmc-carte__fichier">📎 {rel.preview.fileName}</p>
                  <p className="jmc-carte__aide">
                    {resumeMasquage
                      ? `Masqués : ${resumeMasquage}.`
                      : "Aucun nom ni coordonnée repéré dans ce document."}{" "}
                    Aucun nom connu ne reste visible.
                  </p>
                  {rel.preview.ocr ? (
                    <p className="jmc-carte__alerte">
                      Document scanné : une lettre mal lue peut laisser passer un nom. Un coup d'œil
                      au détail est conseillé.
                    </p>
                  ) : null}
                  {rel.suspects.length ? (
                    <p className="jmc-carte__alerte">
                      À vérifier avant de valider (un nom ?) : {rel.suspects.slice(0, 8).join(", ")}
                      {rel.suspects.length > 8 ? "…" : ""}. Ouvrez le détail pour masquer chaque mot
                      ou confirmer qu'il n'est pas confidentiel.
                    </p>
                  ) : null}
                  <div className="jmc-boutons">
                    <button
                      type="button"
                      className="jm-btn"
                      disabled={lecture !== null || rel.suspects.length > 0}
                      onClick={() => void joindreRelu()}
                    >
                      Valider le masquage
                    </button>
                    <button
                      type="button"
                      className="jm-btn jm-btn--clair"
                      onClick={() => setDetail(true)}
                    >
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

              {prepared ? (
                <section className="jmc-carte" aria-labelledby="ce-qui-part">
                  <h2 id="ce-qui-part" tabIndex={-1} ref={relecture}>
                    Voici ce qui partira vers l'IA
                  </h2>
                  <p className="jmc-carte__texte">
                    <Etiquete text={prepared.labeled} />
                  </p>
                  {prepared.replacements.length ? (
                    <ul className="jmc-masques" aria-label="Noms masqués">
                      {prepared.replacements.map((r) => (
                        <li key={r.label}>
                          <span className="jm-preuve__jeton">[{r.label}]</span> {r.original}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {prepared.documents.length ? (
                    <div className="jmc-carte__aide">
                      Avec la version relue, sans les noms, de :
                      <ul className="jmc-pj">
                        {prepared.documents.map((d) => (
                          <li key={d.id}>📎 {d.fileName}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {prepared.suspects.length ? (
                    <div className="jmc-suspects">
                      <p className="jmc-carte__aide">
                        Mots restés lisibles : masquez chaque nom, ou confirmez qu'il n'est pas
                        confidentiel. L'envoi reste bloqué tant qu'il en reste.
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
                            <button
                              type="button"
                              className="jm-btn jm-btn--clair"
                              aria-label={`${mot} n'est pas confidentiel`}
                              onClick={() => pasConfidentiel(mot)}
                            >
                              Pas confidentiel
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <details className="jmc-oubli">
                    <summary>Un nom est resté lisible ?</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const value = ajout.trim();
                        if (value.length >= 2) masquer({ kind: ajoutType, value });
                      }}
                    >
                      <label htmlFor="assistant-ajout" className="jm-sr">
                        Terme à masquer
                      </label>
                      <input
                        id="assistant-ajout"
                        value={ajout}
                        onChange={(e) => setAjout(e.target.value)}
                        placeholder="Le nom à masquer"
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
                  </details>
                  {conversationId ? (
                    <p className="jmc-carte__aide">
                      Jean Michel relira aussi la fin de cette conversation, son carnet et vos
                      retours, toujours sans les noms.
                    </p>
                  ) : null}
                  {/* P1 : destination et contenu complet visibles avant l'envoi. */}
                  <p className="jmc-carte__aide">
                    Destination : <strong>{prepared.destination}</strong>
                  </p>
                  <details className="jmc-oubli">
                    <summary>
                      Voir le message complet envoyé (
                      {prepared.message.length.toLocaleString("fr-FR")} caractères)
                    </summary>
                    <pre
                      tabIndex={0}
                      style={{
                        whiteSpace: "pre-wrap",
                        maxHeight: "18rem",
                        overflow: "auto",
                        fontSize: "12px",
                      }}
                    >
                      {prepared.message}
                    </pre>
                    <p className="jmc-carte__aide">
                      Les étapes suivantes n'ajoutent que les résultats des outils : listes sans nom
                      (type, date) et texte étiqueté des documents joints ci-dessus.
                    </p>
                  </details>
                  <div className="jmc-boutons">
                    <button
                      type="button"
                      className="jm-btn"
                      disabled={prepared.suspects.length > 0}
                      onClick={() => void valider()}
                    >
                      {prepared.horsDuPoste ? "Envoyer hors du poste" : "Envoyer"}
                    </button>
                    <button type="button" className="jm-btn jm-btn--clair" onClick={modifier}>
                      Modifier
                    </button>
                  </div>
                </section>
              ) : null}

              <form className="jmc-saisie" onSubmit={envoyer} autoComplete="off">
                {joints.length ? (
                  <ul className="jmc-joints" aria-label="Documents joints à la demande">
                    {joints.map((j) => (
                      <li key={j.id}>
                        <span>📎 {j.fileName}</span>
                        <button
                          type="button"
                          disabled={prepared !== null || occupe}
                          aria-label={`Retirer ${j.fileName} de la demande`}
                          onClick={() => setJoints((all) => all.filter((x) => x.id !== j.id))}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <label className="jm-sr" htmlFor="assistant-demande">
                  Votre demande
                </label>
                <textarea
                  id="assistant-demande"
                  ref={(n) => {
                    champ.current = n;
                    champDemande.current = n;
                  }}
                  rows={1}
                  value={texte}
                  disabled={occupe || prepared !== null}
                  placeholder={
                    prepared
                      ? "Validez ou modifiez la demande ci-dessus…"
                      : "Demandez quelque chose à Jean Michel…"
                  }
                  onChange={(e) => setTexte(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void preparer(texte);
                    }
                  }}
                />
                <div className="jmc-saisie__outils">
                  <button
                    type="button"
                    className="jmc-icone jmc-icone--bord"
                    aria-label={
                      micro.status === "recording"
                        ? "Arrêter la dictée"
                        : "Dicter la demande au micro"
                    }
                    title={
                      dictationUnavailableReason() ??
                      (micro.status === "recording" ? "Arrêter et transcrire" : "Dicter la demande")
                    }
                    aria-pressed={micro.status === "recording"}
                    data-dictee={micro.status === "recording" ? "actif" : dictee}
                    disabled={
                      occupe ||
                      prepared !== null ||
                      dictee === "transcription" ||
                      micro.status === "starting"
                    }
                    onClick={() => {
                      if (micro.status === "recording") micro.stop();
                      else void micro.start();
                    }}
                  >
                    {dictee === "transcription" ? "…" : micro.status === "recording" ? "■" : "🎙"}
                  </button>
                  {micro.status === "recording" ? (
                    <span className="jmc-dictee" role="status">
                      Dictée {Math.floor(micro.elapsed / 60)}:
                      {String(micro.elapsed % 60).padStart(2, "0")}
                      <button
                        type="button"
                        onClick={() => micro.cancel()}
                        aria-label="Abandonner la dictée"
                      >
                        Annuler
                      </button>
                    </span>
                  ) : null}
                  <div className="jmc-plus" ref={menuRef}>
                    <button
                      type="button"
                      className="jmc-icone jmc-icone--bord"
                      aria-label="Joindre des documents"
                      title="Joindre des documents"
                      aria-haspopup="menu"
                      aria-expanded={menu}
                      disabled={!peutJoindre}
                      onClick={() => setMenu((m) => !m)}
                    >
                      ＋
                    </button>
                    {menu ? (
                      <div className="jmc-menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenu(false);
                            fichiers.current?.click();
                          }}
                        >
                          📎 Joindre des fichiers…
                          <span>PDF, Word, scan ou photo · {MAX_JOINTS} au plus</span>
                        </button>
                        {rangesDispo.length ? (
                          <>
                            <p className="jmc-menu__titre">Documents déjà rangés</p>
                            <div className="jmc-menu__liste">
                              {rangesDispo.slice(0, 30).map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMenu(false);
                                    joindreRange(d.id);
                                  }}
                                >
                                  {d.fileName}
                                </button>
                              ))}
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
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
                  </div>
                  {joints.length ? (
                    <span className="jmc-saisie__compte">
                      {joints.length}/{MAX_JOINTS} documents
                    </span>
                  ) : null}
                  <button
                    type="submit"
                    className="jmc-envoi"
                    disabled={!texte.trim() || occupe || prepared !== null || dicteeEnCours.current}
                    aria-label="Préparer l'envoi"
                    title="Préparer l'envoi (Entrée)"
                  >
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                      <path
                        d="M9 14V4m0 0-4 4m4-4 4 4"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              </form>
              <p className="jmc-note">
                Les noms sont remplacés par des étiquettes et vous relisez chaque demande, avec sa
                destination, avant l'envoi. Entrée pour envoyer, Maj + Entrée pour aller à la ligne.
              </p>

              {accueil ? (
                <div className="jmc-exemples" role="group" aria-label="Exemples de demande">
                  {EXEMPLES.map((e) => (
                    <button key={e} type="button" onClick={() => void preparer(e)}>
                      {e}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      <Fenetre
        ouverte={vueDetail}
        titre="Détail du masquage"
        large
        fermable={!conflit}
        onFermer={() => setDetail(false)}
      >
        <RelectureDocument r={rel} headingRef={relectureDoc} position={lot}>
          <button
            type="button"
            className="jm-btn"
            style={{ width: "100%" }}
            disabled={lecture !== null || conflit || rel.suspects.length > 0}
            onClick={() => void joindreRelu()}
          >
            Valider le masquage
          </button>
          <p className="mt-1 text-xs text-muted-foreground">
            Le document relu est rangé dans Documents et joint à votre demande. Rien ne part vers
            l'IA avant que vous envoyiez la demande.
          </p>
          <button
            type="button"
            className="jm-btn jm-btn--fantome mt-2"
            style={{ width: "100%" }}
            onClick={() => abandonnerRelu()}
          >
            {attente.length ? "Passer ce document" : "Ne pas joindre ce document"}
          </button>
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
      </Fenetre>

      <Fenetre ouverte={carnet} titre="Carnet de l'assistant" onFermer={() => setCarnet(false)}>
        <p className="jmc-carte__aide">
          Ce que Jean Michel doit retenir d'une fois sur l'autre. Il relit ces notes, sans les noms,
          à chaque demande ; il peut en proposer, vous décidez.
        </p>
        {notes.length ? (
          <ul className="jmc-notes">
            {notes.map((n) => (
              <li key={n.id}>
                <span>{n.text}</span>
                <button
                  type="button"
                  className="jmc-icone"
                  aria-label={`Effacer la note « ${n.text} »`}
                  title="Effacer"
                  onClick={() => void effacerNote(n.id)}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="jmc-carte__aide">Aucune note pour l'instant.</p>
        )}
        <form className="jmc-notes__ajout" onSubmit={(e) => void ajouterNote(e)}>
          <label htmlFor="assistant-note" className="jm-sr">
            Ajouter une note
          </label>
          <input
            id="assistant-note"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Par exemple : réponses courtes, en liste"
          />
          <button type="submit" className="jm-btn" disabled={note.trim().length < 5}>
            Ajouter
          </button>
        </form>
      </Fenetre>
    </Coque>
  );
}
