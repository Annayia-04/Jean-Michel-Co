import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SimpleMarkdown } from "@/components/SimpleMarkdown";
import { assistantFeedback } from "@/functions/assistant";

// Morceaux d'interface de l'assistant, présentés comme un fil de discussion classique :
// barre des conversations à gauche, fil centré, zone de saisie en bas.

export type Joint = { id: string; fileName: string };
export type Feedback = "utile" | "pas_utile" | null;
export type Etape = { outil: string; pensee: string };
export type Conversation = { id: string; title: string; updatedAt: string };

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

// Texte étiqueté avec les étiquettes surlignées : c'est exactement ce qui partira vers l'IA.
export function Etiquete({ text }: { text: string }) {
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

export function Avatar() {
  return (
    <span className="jmc-avatar" aria-hidden="true">
      JM
    </span>
  );
}

export function PiecesJointes({ documents }: { documents: Joint[] }) {
  if (!documents.length) return null;
  return (
    <ul className="jmc-pj" aria-label="Documents joints">
      {documents.map((d) => (
        <li key={d.id}>
          <span aria-hidden="true">📎</span> {d.fileName}
        </li>
      ))}
    </ul>
  );
}

export function MessagePersonne({ text, documents }: { text: string; documents: Joint[] }) {
  return (
    <div className="jmc-msg jmc-msg--moi">
      <div className="jmc-bulle">
        <span className="jm-sr">Vous : </span>
        {text}
        <PiecesJointes documents={documents} />
      </div>
    </div>
  );
}

// Réponse de l'assistant : étapes repliées, texte, actions à valider, puis retour et copie.
export function MessageAssistant({
  text,
  steps,
  children,
  messageId,
  feedback,
  feedbackNote,
  onFeedback,
}: {
  text: string;
  steps: Etape[];
  children?: ReactNode;
  messageId: string;
  feedback: Feedback;
  feedbackNote: string;
  onFeedback: (feedback: Feedback, note: string) => void;
}) {
  async function copier() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Réponse copiée.");
    } catch {
      toast.error("Copie refusée par le navigateur.");
    }
  }
  return (
    <article className="jmc-msg jmc-msg--jm" aria-label="Réponse de Jean Michel">
      <Avatar />
      <div className="jmc-msg__corps">
        {steps.length ? (
          <details className="jmc-etapes">
            <summary>
              {steps.length} étape{steps.length > 1 ? "s" : ""} suivie{steps.length > 1 ? "s" : ""}
            </summary>
            <ol>
              {steps.map((s, j) => (
                <li key={j}>
                  <b>{OUTILS[s.outil] ?? s.outil}</b>
                  {s.pensee ? <span> · {s.pensee}</span> : null}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
        <div className="jmc-texte">
          <SimpleMarkdown text={text} />
        </div>
        {children}
        {messageId ? (
          <Retour
            messageId={messageId}
            feedback={feedback}
            note={feedbackNote}
            onChange={onFeedback}
            onCopy={() => void copier()}
          />
        ) : null}
      </div>
    </article>
  );
}

// Retour sur une réponse : relu par l'assistant aux demandes suivantes pour s'ajuster.
function Retour({
  messageId,
  feedback,
  note,
  onChange,
  onCopy,
}: {
  messageId: string;
  feedback: Feedback;
  note: string;
  onChange: (feedback: Feedback, note: string) => void;
  onCopy: () => void;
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
    <div className="jmc-retour">
      <div
        className="jmc-retour__boutons"
        role="group"
        aria-label="Cette réponse vous a-t-elle aidé ?"
      >
        <button
          type="button"
          className="jmc-icone"
          title="Copier la réponse"
          aria-label="Copier la réponse"
          onClick={onCopy}
        >
          ⧉
        </button>
        <button
          type="button"
          className="jmc-icone"
          title="Réponse utile"
          aria-label="Réponse utile"
          aria-pressed={feedback === "utile"}
          disabled={envoi}
          onClick={() => void envoyer("utile", "")}
        >
          👍
        </button>
        <button
          type="button"
          className="jmc-icone"
          title="Réponse pas utile"
          aria-label="Réponse pas utile"
          aria-pressed={feedback === "pas_utile"}
          aria-expanded={ouvert}
          disabled={envoi}
          onClick={() => setOuvert((o) => !o)}
        >
          👎
        </button>
      </div>
      {feedback === "pas_utile" && note && !ouvert ? (
        <p className="jmc-retour__note">Votre remarque : {note}</p>
      ) : null}
      {ouvert ? (
        <form
          className="jmc-retour__form"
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

// Conversations groupées par ancienneté, comme dans les assistants habituels.
function groupes(conversations: Conversation[]) {
  const debutJour = new Date();
  debutJour.setHours(0, 0, 0, 0);
  const jour = debutJour.getTime();
  const semaine = jour - 6 * 86_400_000;
  const out: { titre: string; items: Conversation[] }[] = [
    { titre: "Aujourd'hui", items: [] },
    { titre: "7 derniers jours", items: [] },
    { titre: "Plus ancien", items: [] },
  ];
  for (const c of conversations) {
    const t = new Date(c.updatedAt).getTime();
    out[t >= jour ? 0 : t >= semaine ? 1 : 2]?.items.push(c);
  }
  return out.filter((g) => g.items.length);
}

export function BarreConversations({
  conversations,
  actif,
  occupe,
  notes,
  onNouvelle,
  onReprendre,
  onSupprimer,
  onCarnet,
}: {
  conversations: Conversation[];
  actif?: string | undefined;
  occupe: boolean;
  notes: number;
  onNouvelle: () => void;
  onReprendre: (id: string) => void;
  onSupprimer: (id: string, title: string) => void;
  onCarnet: () => void;
}) {
  return (
    <aside className="jmc-barre" aria-label="Conversations">
      <button type="button" className="jmc-nouveau" disabled={occupe} onClick={onNouvelle}>
        <span aria-hidden="true">＋</span> Nouvelle conversation
      </button>
      <nav className="jmc-historique" aria-label="Conversations précédentes">
        {conversations.length === 0 ? (
          <p className="jmc-barre__vide">Vos conversations apparaîtront ici.</p>
        ) : (
          groupes(conversations).map((g) => (
            <div key={g.titre} className="jmc-groupe">
              <p className="jmc-groupe__titre">{g.titre}</p>
              <ul>
                {g.items.map((c) => (
                  <li key={c.id} data-actif={c.id === actif || undefined}>
                    <button
                      type="button"
                      className="jmc-conv"
                      disabled={occupe}
                      aria-current={c.id === actif ? "page" : undefined}
                      title={c.title}
                      onClick={() => onReprendre(c.id)}
                    >
                      {c.title}
                    </button>
                    <button
                      type="button"
                      className="jmc-conv__suppr"
                      disabled={occupe}
                      aria-label={`Supprimer la conversation « ${c.title} »`}
                      title="Supprimer"
                      onClick={() => onSupprimer(c.id, c.title)}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </nav>
      <button type="button" className="jmc-carnet-btn" onClick={onCarnet}>
        <span aria-hidden="true">📒</span> Carnet de l'assistant
        <span className="jmc-compte">{notes}</span>
      </button>
    </aside>
  );
}

// Fenêtre modale native : Échap ferme, le reste de la page est inerte pendant l'ouverture.
export function Fenetre({
  ouverte,
  titre,
  onFermer,
  fermable = true,
  large = false,
  children,
}: {
  ouverte: boolean;
  titre: string;
  onFermer: () => void;
  fermable?: boolean;
  large?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ouverte && !d.open) d.showModal();
    if (!ouverte && d.open) d.close();
  }, [ouverte]);
  return (
    <dialog
      ref={ref}
      className={large ? "jmc-fenetre jmc-fenetre--large" : "jmc-fenetre"}
      aria-label={titre}
      onCancel={(e) => {
        e.preventDefault();
        if (fermable) onFermer();
      }}
    >
      <div className="jmc-fenetre__tete">
        <h2>{titre}</h2>
        {fermable ? (
          <button type="button" className="jmc-icone" aria-label="Fermer" onClick={onFermer}>
            ✕
          </button>
        ) : null}
      </div>
      <div className="jmc-fenetre__corps">{ouverte ? children : null}</div>
    </dialog>
  );
}
