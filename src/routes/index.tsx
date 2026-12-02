import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Enseigne } from "@/components/jm/Enseigne";
import { Visite } from "@/components/jm/Visite";
import { confierFichiers } from "@/lib/fichiers-en-attente";
import { SAS_ACCEPT } from "@/lib/sas";

// Accueil « seuil », reprise exacte de docs/02-ux-ui/prototypes/jean-michel.html :
// enseigne, nom, filet de section, champ, trois exemples, sortie sans l'assistant, mention.
// La colonne fait 720 px à `12.5 % + 24 px` du bord ; les repères sont à `75 % + 24 px`.
// La salutation n'est jamais portée par l'enseigne seule : le titre lu est le `h1` masqué.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Posez une question sur un document, ou déposez-le : vos noms sont masqués avant toute lecture.",
      },
    ],
  }),
  component: Accueil,
});

// Les trois demandes de la cliente (PRD, PO-16), pas trois cas d'école.
const EXEMPLES = [
  { label: "Relire un contrat", type: "contrat_travail" },
  { label: "Trier 10 CV", type: "cv" },
  { label: "Analyser un devis", type: "devis" },
] as const;

// Comme dans l'assistant : 10 documents au plus par demande.
const MAX_FICHIERS = 10;

function Accueil() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const [demande, setDemande] = useState("");
  const champ = useRef<HTMLTextAreaElement>(null);
  const choix = useRef<HTMLInputElement>(null);
  // Fichiers posés sur l'accueil : relus et masqués par l'assistant avant de rejoindre la demande.
  const [fichiers, setFichiers] = useState<File[]>([]);
  const [survol, setSurvol] = useState(false);
  const prenom = user?.name?.split(" ")[0] ?? "vous";

  // La demande libre est confiée à l'assistant, qui la masque et la montre avant tout envoi : on la
  // dépose en mémoire de session seulement, jamais sur le disque (le texte d'origine ne s'écrit pas).
  function envoyer(event: FormEvent) {
    event.preventDefault();
    const texte = demande.trim();
    if (!texte && !fichiers.length) return;
    if (texte) {
      try {
        sessionStorage.setItem("jm:demande", texte);
      } catch {
        // Stockage indisponible (navigation privée) : la demande n'est simplement pas reprise.
      }
    }
    // Les fichiers passent en mémoire seulement ; l'assistant ouvre leur relecture sans changer de page.
    if (fichiers.length) confierFichiers(fichiers);
    void navigate({ to: "/assistant" });
  }

  function ajouter(list: FileList | null | undefined) {
    const nouveaux = Array.from(list ?? []);
    if (!nouveaux.length) return;
    setFichiers((actuels) => {
      const place = MAX_FICHIERS - actuels.length;
      if (nouveaux.length > place) {
        toast.error(
          place > 0
            ? `${MAX_FICHIERS} documents au plus : seuls les ${place} premiers sont ajoutés.`
            : `${MAX_FICHIERS} documents au plus.`,
        );
      }
      return [...actuels, ...nouveaux.slice(0, Math.max(place, 0))];
    });
  }

  function grandir() {
    const el = champ.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }

  return (
    <div className="jm">
      <div className="jm-stage">
        <div className="jm-gridlines" aria-hidden="true" />

        <p className="jm-mark">
          <b>Jean Michel</b>
          <i aria-hidden="true" />
          assistant documentaire
        </p>

        <main className="jm-home">
          <h1 className="jm-sr">Bonjour {prenom}.</h1>

          <Enseigne texte="Bonjour" />

          <p className="jm-hello">{prenom}.</p>

          <p className="jm-sub">Que voulez-vous faire ?</p>

          <form
            className="jm-composer"
            data-survol={survol || undefined}
            onSubmit={envoyer}
            autoComplete="off"
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setSurvol(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setSurvol(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setSurvol(false);
              ajouter(e.dataTransfer.files);
            }}
          >
            <label className="jm-composer__label" htmlFor="demande">
              Votre demande
            </label>
            <div className="jm-line-row">
              <textarea
                id="demande"
                ref={champ}
                rows={1}
                value={demande}
                placeholder="Posez une question, ou déposez un fichier…"
                onChange={(e) => setDemande(e.target.value)}
                onInput={grandir}
              />
              <button
                type="button"
                className="jm-icon-btn"
                aria-label="Joindre des fichiers"
                title={`Joindre des fichiers (${MAX_FICHIERS} au plus)`}
                disabled={fichiers.length >= MAX_FICHIERS}
                onClick={() => choix.current?.click()}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 18 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12.5 5.5 6.8 11.2a2.3 2.3 0 0 0 3.3 3.3l5.4-5.4a3.9 3.9 0 0 0-5.5-5.5L4.4 9.2" />
                </svg>
              </button>
              <input
                ref={choix}
                type="file"
                multiple
                accept={SAS_ACCEPT}
                className="jm-sr"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  ajouter(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="submit"
                className="jm-send"
                disabled={!demande.trim() && !fichiers.length}
              >
                <span className="jm-sr">Envoyer</span>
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
            {fichiers.length ? (
              <ul className="jm-fichiers" aria-label="Fichiers joints à la demande">
                {fichiers.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    <span>📎 {f.name}</span>
                    <button
                      type="button"
                      aria-label={`Retirer ${f.name}`}
                      onClick={() => setFichiers((all) => all.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </form>

          <div className="jm-chips" role="group" aria-label="Exemples de demande">
            {EXEMPLES.map((exemple) => (
              <button
                key={exemple.type}
                type="button"
                className="jm-chip"
                onClick={() => void navigate({ to: "/sas", search: { type: exemple.type } })}
              >
                {exemple.label}
              </button>
            ))}
          </div>

          <button type="button" className="jm-enter" onClick={() => void navigate({ to: "/sas" })}>
            Entrer sans l'assistant <span aria-hidden="true">→</span>
          </button>

          <p className="jm-foot">
            Vos noms sont masqués avant toute lecture. Rien ne quitte cet ordinateur.
          </p>
        </main>

        <aside className="jm-specs" aria-hidden="true">
          <p>
            <b>09</b> dossiers, du type détecté
          </p>
          <p>
            <b>120 s</b> de relecture visée
          </p>
        </aside>

        <Visite />
      </div>
    </div>
  );
}
