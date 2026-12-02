import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Coque } from "@/components/jm/Coque";
import { PanneauDocuments } from "@/components/jm/PanneauDocuments";
import { SimpleMarkdown } from "@/components/SimpleMarkdown";
import { assistantDecide, assistantPrepare, assistantRun } from "@/functions/assistant";
import { sasListStored } from "@/functions/sas";

// Jean Michel, l'assistant : on lui confie une tâche en langage courant.
// 1. la demande est pseudonymisée et montrée telle qu'elle partira ; la personne la valide ;
// 2. l'assistant enchaîne quelques étapes (documents relus, mails en attente, modèles) ;
// 3. il répond, et chaque action proposée attend un clic « Valider » ou « Refuser ».
export const Route = createFileRoute("/assistant")({
  loader: () => sasListStored(),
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
type Message =
  | { role: "personne"; text: string }
  | { role: "assistant"; text: string; steps: Result["steps"]; proposals: ProposalState[] };

const OUTILS: Record<string, string> = {
  lister_documents: "Consulte les documents rangés",
  lire_document: "Lit un document relu",
  lister_mails: "Regarde les pièces jointes reçues",
  lister_modeles: "Consulte les modèles de contrat",
  proposer_rangement: "Prépare un rangement",
  proposer_brouillon: "Prépare un brouillon",
  proposer_import_mail: "Prépare l'ouverture d'une pièce jointe",
  proposer_contrat: "Prépare un contrat depuis un modèle",
};

const EXEMPLES = [
  "Quels documents ai-je rangés cette semaine ?",
  "Résume le dernier contrat de travail et ses points de vigilance",
  "Ai-je reçu des pièces jointes par e-mail ?",
];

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

function Assistant() {
  const documents = Route.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const [texte, setTexte] = useState("");
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [etat, setEtat] = useState<"libre" | "preparation" | "travail">("libre");
  const [ajout, setAjout] = useState("");
  const [ajoutType, setAjoutType] = useState<ManualTerm["kind"]>("PERSONNE");
  const champ = useRef<HTMLTextAreaElement>(null);
  const relecture = useRef<HTMLHeadingElement>(null);
  const fin = useRef<HTMLDivElement>(null);

  async function preparer(demande: string, manual: ManualTerm[] = []) {
    const text = demande.trim();
    if (text.length < 3) return;
    setEtat("preparation");
    try {
      const p = await assistantPrepare({ data: { text, conversationId, manual } });
      setConversationId(p.conversationId);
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
    const { approvalId, original } = prepared;
    setPrepared(null);
    setMessages((m) => [...m, { role: "personne", text: original }]);
    setEtat("travail");
    try {
      const r = await assistantRun({ data: { approvalId } });
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: r.answer,
          steps: r.steps,
          proposals: r.proposals.map((p) => ({ ...p, statut: "attente" })),
        },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "L'assistant n'a pas pu répondre.";
      setMessages((m) => [
        ...m,
        { role: "assistant", text: `**Rien n'a été fait.** ${message}`, steps: [], proposals: [] },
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

  async function decider(p: ProposalState, accept: boolean) {
    majProposition(p.id, "encours");
    try {
      const r = await assistantDecide({ data: { id: p.id, accept } });
      majProposition(p.id, accept ? "validee" : "refusee");
      if (r.kind === "refusee") return;
      toast.success(r.message);
      // La colonne de droite reflète le nouveau rangement.
      if (r.kind === "rangement") void router.invalidate();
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

  return (
    <Coque commandes={<PanneauDocuments documents={documents} />} pastille={documents.length}>
      <p className="jm-bord__head">
        Assistant <span>· une tâche en langage courant, rien sans votre accord</span>
      </p>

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
              : "Jean Michel travaille…"}
          </p>
        ) : null}
        <div ref={fin} />
      </div>

      <form className="jm-composer jm-assistant__saisie" onSubmit={envoyer} autoComplete="off">
        <label className="jm-composer__label" htmlFor="assistant-demande">
          Votre demande
        </label>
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
