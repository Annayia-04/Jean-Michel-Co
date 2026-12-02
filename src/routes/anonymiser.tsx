import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Coque } from "@/components/jm/Coque";
import { listCampaigns } from "@/functions/campaigns";
import { listPendingCandidates, uploadCvs } from "@/functions/candidates";
import { getGmailStatus, syncGmailNow } from "@/functions/gmail";
import { sasListStored } from "@/functions/sas";
import {
  CV_ACCEPT,
  CV_FORMATS_LABEL,
  MAX_FILES_PER_UPLOAD,
  MAX_FILE_MB,
  isCvFile,
} from "@/lib/candidate-types";
import { confierFichier } from "@/lib/depot";
import { DOC_TYPES, FOLDER_LABELS, SAS_ACCEPT, SAS_FORMATS_LABEL } from "@/lib/sas";
import { campaignAxes, summarizeAxes } from "@/lib/scoring";

// Écran 3 de la maquette V2 : « Anonymiser ». C'est désormais le seul point d'entrée des
// documents — il a absorbé `/import`, qui proposait le même geste pour les CV.
//
// Deux portes, une seule feuille :
//   - « Un document » : n'importe quel contrat, devis ou courrier → parcours du Sas
//     (src/lib/depot.ts) : lecture, étiquetage, vérification.
//   - « Des CV » : dépôt multiple, campagne et traitement. Chaque CV est anonymisé à la réception
//     (ingestCv) puis relu par une personne avant analyse — la relecture ne se saute pas.
// Les deux respectent la même règle : rien ne sort de l'ordinateur, l'IA ne voit jamais l'original.

export const Route = createFileRoute("/anonymiser")({
  loader: async () => {
    const [documents, campaigns, pending, gmail] = await Promise.all([
      sasListStored(),
      listCampaigns(),
      listPendingCandidates(),
      getGmailStatus(),
    ]);
    return { documents, campaigns, pending, gmail };
  },
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Déposez un contrat, un devis ou des CV : les noms sont masqués avant toute lecture, sur cet ordinateur.",
      },
    ],
  }),
  component: Anonymiser,
});

type UploadResult = {
  fileName: string;
  ok: boolean;
  message: string;
  candidateId?: string;
  toReview?: boolean;
};

const TRAITEMENTS = [
  {
    id: "relire",
    label: "Anonymiser, puis relire et analyser tout de suite",
    help: "Après l'envoi, la relecture du premier CV s'ouvre. « Valider et analyser » passe au CV suivant.",
  },
  {
    id: "attente",
    label: "Anonymiser et mettre en attente de relecture",
    help: "Les CV rejoignent la liste « CV à traiter » : vous les relirez plus tard.",
  },
] as const;
type TraitementId = (typeof TRAITEMENTS)[number]["id"];
const CLE_TRAITEMENT = "import-traitement";

function traitementsEnregistres(): Record<string, TraitementId> {
  try {
    const sauve = JSON.parse(localStorage.getItem(CLE_TRAITEMENT) ?? "{}") as Record<string, string>;
    return Object.fromEntries(
      Object.entries(sauve).filter((e): e is [string, TraitementId] =>
        TRAITEMENTS.some((t) => t.id === e[1]),
      ),
    );
  } catch {
    return {};
  }
}

function Anonymiser() {
  const { documents, campaigns, pending, gmail } = Route.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();

  const [mode, setMode] = useState<"document" | "cv">("document");
  const [survol, setSurvol] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  const ouvertes = campaigns.filter((c) => c.status !== "Clôturée");
  const [campagneId, setCampagneId] = useState(ouvertes[0]?.id ?? "");
  const [traitements, setTraitements] = useState<Record<string, TraitementId>>({});
  useEffect(() => setTraitements(traitementsEnregistres()), []);
  const traitement: TraitementId = traitements[campagneId] ?? "relire";
  const aide = TRAITEMENTS.find((t) => t.id === traitement)?.help;
  const campagne = ouvertes.find((c) => c.id === campagneId);

  const [fichiers, setFichiers] = useState<File[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [avance, setAvance] = useState(0);
  const [resultats, setResultats] = useState<UploadResult[]>([]);
  const [releve, setReleve] = useState(false);
  const aRelire = pending.filter((p) => p.status === "a_relire");

  function recevoirDocument(fichier: File | undefined) {
    if (!fichier) return;
    if (fichier.size > MAX_FILE_MB * 1024 * 1024) {
      setRefus(`Fichier trop lourd : ${MAX_FILE_MB} Mo au maximum.`);
      return;
    }
    setRefus(null);
    confierFichier(fichier);
    void navigate({ to: "/sas" });
  }

  function choisirCv(liste: FileList | null) {
    const depots = Array.from(liste ?? []);
    const acceptes = depots.filter((f) => isCvFile(f.name, f.type));
    const refuses = depots.length - acceptes.length;
    if (refuses > 0)
      setRefus(
        `${refuses} fichier${refuses > 1 ? "s" : ""} ignoré${refuses > 1 ? "s" : ""} : formats acceptés ${CV_FORMATS_LABEL}.`,
      );
    else setRefus(null);
    if (acceptes.length > MAX_FILES_PER_UPLOAD)
      setRefus(`${MAX_FILES_PER_UPLOAD} fichiers maximum par dépôt.`);
    setFichiers(acceptes.slice(0, MAX_FILES_PER_UPLOAD));
    setResultats([]);
  }

  // Un envoi par fichier : progression visible, et un fichier en échec n'empêche pas les autres.
  async function envoyerCv() {
    if (!campagneId || fichiers.length === 0) return;
    setEnvoi(true);
    setResultats([]);
    const tous: UploadResult[] = [];
    for (const [i, fichier] of fichiers.entries()) {
      setAvance(i + 1);
      if (fichier.size > MAX_FILE_MB * 1024 * 1024) {
        tous.push({
          fileName: fichier.name,
          ok: false,
          message: `Fichier trop lourd (${MAX_FILE_MB} Mo maximum).`,
        });
      } else {
        try {
          const form = new FormData();
          form.set("campaignId", campagneId);
          form.append("files", fichier);
          tous.push(...(await uploadCvs({ data: form })));
        } catch (erreur) {
          tous.push({
            fileName: fichier.name,
            ok: false,
            message: erreur instanceof Error ? erreur.message : "L'envoi a échoué.",
          });
        }
      }
      setResultats([...tous]);
    }
    setFichiers([]);
    setEnvoi(false);
    setAvance(0);
    await router.invalidate();
    const ok = tous.filter((r) => r.ok).length;
    if (ok) toast.success(`${ok} CV reçu${ok > 1 ? "s" : ""} et anonymisé${ok > 1 ? "s" : ""}.`);
    if (ok < tous.length)
      toast.error(
        `${tous.length - ok} fichier${tous.length - ok > 1 ? "s" : ""} non envoyé${tous.length - ok > 1 ? "s" : ""}.`,
      );
    const premier = tous.find((r) => r.ok && r.toReview && r.candidateId);
    if (traitement === "relire" && premier?.candidateId) {
      await navigate({ to: "/relecture/$id", params: { id: premier.candidateId } });
    }
  }

  function choisirTraitement(id: TraitementId) {
    const suivant = { ...traitements, [campagneId]: id };
    setTraitements(suivant);
    try {
      localStorage.setItem(CLE_TRAITEMENT, JSON.stringify(suivant));
    } catch {
      // Stockage indisponible : le choix vaut pour cette visite seulement.
    }
  }

  const enCv = mode === "cv";

  return (
    <Coque
      pastille={documents.length}
      commandes={
        <>
          <header className="jm-panneau__tete">
            <span className="jm-panneau__avatar" aria-hidden="true">
              JM
            </span>
            <span>
              <b>Jean Michel</b>
              <i>
                {documents.length} document{documents.length > 1 ? "s" : ""} rangé
                {documents.length > 1 ? "s" : ""}
              </i>
            </span>
          </header>
          <div className="jm-panneau__corps">
            <p className="jm-panneau__titre">
              Tous <span>{documents.length}</span>
            </p>
            {documents.length === 0 ? (
              <p className="jm-panneau__vide">Aucun document rangé pour le moment.</p>
            ) : (
              <ul className="jm-liste">
                {documents.map((document, index) => (
                  <li key={document.id}>
                    <span className="jm-liste__no" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="jm-liste__nom">{document.fileName}</span>
                    <span className="jm-liste__dossier">
                      {FOLDER_LABELS[document.docType] ?? DOC_TYPES.autre}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      }
    >
      <p className="jm-bord__head">
        Espace de travail <span>· glissez un fichier n'importe où</span>
      </p>

      <div className="jm-seg" role="tablist" aria-label="Ce que vous déposez">
        <button
          type="button"
          role="tab"
          aria-selected={!enCv}
          className="jm-seg__item"
          data-actif={!enCv}
          onClick={() => setMode("document")}
        >
          Un document
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={enCv}
          className="jm-seg__item"
          data-actif={enCv}
          onClick={() => setMode("cv")}
        >
          Des CV <span className="jm-seg__compte">{aRelire.length}</span>
        </button>
      </div>

      {enCv ? (
        <section className="jm-cv" aria-labelledby="cv-titre">
          <h2 id="cv-titre" className="jm-cv__titre">
            Déposer des CV
          </h2>
          <p className="jm-cv__aide">
            Chaque CV est anonymisé dès sa réception, puis relu par vous avant d'être transmis à
            l'analyse. L'IA ne voit jamais la version d'origine.
          </p>

          {ouvertes.length === 0 ? (
            <p className="jm-cv__aide">
              Aucune campagne ouverte.{" "}
              <Link to="/rh" className="jm-lien">
                Créez une campagne
              </Link>{" "}
              pour déposer des CV.
            </p>
          ) : (
            <>
              <div className="jm-cv__reglages">
                <div className="jm-champ">
                  <label htmlFor="campagne">Campagne</label>
                  <select
                    id="campagne"
                    value={campagneId}
                    onChange={(e) => setCampagneId(e.target.value)}
                  >
                    {ouvertes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                        {c.location ? ` — ${c.location}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="jm-champ">
                  <label htmlFor="traitement">Traitement</label>
                  <select
                    id="traitement"
                    value={traitement}
                    aria-describedby="traitement-aide"
                    onChange={(e) => choisirTraitement(e.target.value as TraitementId)}
                  >
                    {TRAITEMENTS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p id="traitement-aide" className="jm-cv__aide">
                {aide}
                {campagne
                  ? ` L'analyse notera chaque CV selon les axes de cette campagne : ${summarizeAxes(campaignAxes(campagne))}.`
                  : ""}
              </p>

              <label
                className="jm-drop"
                data-survol={survol}
                onDragOver={(e) => {
                  e.preventDefault();
                  setSurvol(true);
                }}
                onDragLeave={() => setSurvol(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setSurvol(false);
                  choisirCv(e.dataTransfer.files);
                }}
              >
                <input
                  type="file"
                  accept={CV_ACCEPT}
                  multiple
                  className="jm-sr"
                  onChange={(e) => {
                    choisirCv(e.target.files);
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
                <p className="jm-drop__titre">Déposez vos CV ici</p>
                <p className="jm-drop__sous">
                  {CV_FORMATS_LABEL} · jusqu'à {MAX_FILES_PER_UPLOAD} fichiers de {MAX_FILE_MB} Mo
                </p>
                <span className="jm-drop__bouton">Parcourir les fichiers</span>
              </label>

              {fichiers.length > 0 ? (
                <div className="jm-cv__liste">
                  <ul>
                    {fichiers.map((f) => (
                      <li key={f.name}>
                        {f.name} <span>· {Math.round(f.size / 1024)} Ko</span>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="jm-btn" onClick={envoyerCv} disabled={envoi}>
                    {envoi
                      ? `Anonymisation… ${avance}/${fichiers.length}`
                      : `Envoyer ${fichiers.length} CV`}
                  </button>
                </div>
              ) : null}

              {resultats.length > 0 ? (
                <ul className="jm-cv__resultats" aria-live="polite">
                  {resultats.map((r) => (
                    <li key={r.fileName} data-ok={r.ok}>
                      <span aria-hidden="true">{r.ok ? "✓" : "✗"}</span> <b>{r.fileName}</b> —{" "}
                      {r.message}
                    </li>
                  ))}
                </ul>
              ) : null}

              {aRelire.length > 0 ? (
                <Link
                  to="/relecture/$id"
                  params={{ id: aRelire[0]!.id }}
                  className="jm-btn jm-btn--clair"
                >
                  Relire les {aRelire.length} CV en attente
                </Link>
              ) : null}
            </>
          )}

          <div className="jm-gmail">
            <p className="jm-gmail__titre">Boîte Gmail</p>
            {!gmail.configured || !gmail.connected ? (
              <p className="jm-gmail__texte">
                La boîte n'est pas encore connectée.{" "}
                <Link to="/parametres" hash="gmail" className="jm-lien">
                  La configurer dans les Réglages
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="jm-gmail__texte">
                  <span className="jm-gmail__point" aria-hidden="true" /> {gmail.address}
                </p>
                <p className="jm-gmail__texte">
                  Les pièces jointes reçues sont relevées{" "}
                  {gmail.frequency === "manuel"
                    ? " quand vous cliquez sur « Relever la boîte »"
                    : gmail.frequency === "15"
                      ? " toutes les 15 minutes"
                      : " toutes les heures"}
                  , puis proposées ici : rien n'est importé sans votre validation.
                </p>
                <button
                  type="button"
                  className="jm-btn jm-btn--clair"
                  disabled={releve}
                  onClick={async () => {
                    setReleve(true);
                    try {
                      const resume = await syncGmailNow();
                      await router.invalidate();
                      if (resume.ok) toast.success(resume.message);
                      else toast.error(resume.message);
                    } catch (erreur) {
                      toast.error(erreur instanceof Error ? erreur.message : "La relève a échoué.");
                    } finally {
                      setReleve(false);
                    }
                  }}
                >
                  {releve ? "Relève en cours…" : "Relever la boîte"}
                </button>
              </>
            )}
            <ul className="jm-gmail__labels">
              {ouvertes
                .filter((c) => c.gmailLabel)
                .map((c) => (
                  <li key={c.id}>
                    <span>{c.gmailLabel}</span> → {c.title}
                  </li>
                ))}
            </ul>
          </div>
        </section>
      ) : (
        <label
          className="jm-drop"
          data-survol={survol}
          onDragOver={(e) => {
            e.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => {
            e.preventDefault();
            setSurvol(false);
            recevoirDocument(e.dataTransfer.files[0]);
          }}
        >
          <input
            type="file"
            accept={SAS_ACCEPT}
            className="jm-sr"
            onChange={(e) => {
              recevoirDocument(e.target.files?.[0]);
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
          <p className="jm-drop__titre">Déposez un PDF, un Word, un scan ou une photo</p>
          <p className="jm-drop__sous">
            Vos noms sont masqués, la lecture se fait ici. Rien ne part sur le réseau.
          </p>
          <span className="jm-drop__bouton">Parcourir les fichiers</span>
          <p className="jm-drop__formats">
            {SAS_FORMATS_LABEL} · {MAX_FILE_MB} Mo max
          </p>
        </label>
      )}

      {refus ? (
        <p className="jm-drop__formats" style={{ color: "var(--alert)" }} role="alert">
          {refus}
        </p>
      ) : null}

      {!enCv && aRelire.length > 0 ? (
        <p className="jm-cv__aide">
          {aRelire.length} CV attendent une relecture.{" "}
          <button type="button" className="jm-lien" onClick={() => setMode("cv")}>
            Ouvrir la file des CV
          </button>
          {" · "}
          <Link to="/rh" className="jm-lien">
            tableau de bord RH
          </Link>
        </p>
      ) : null}
    </Coque>
  );
}
