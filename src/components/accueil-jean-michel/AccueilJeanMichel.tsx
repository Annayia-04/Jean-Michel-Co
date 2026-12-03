// Accueil Jean Michel : l'écran d'accueil validé (maquette prototypes/jean-michel.html, 2 décembre 2026),
// en un composant React autonome. Aucune dépendance en dehors de React.
//
//  - l'enseigne néon « Bonjour Charlène. » (« Bonsoir » en thème sombre), allumée d'un seul balayage
//    et centrée entre les deux lignes du fond ;
//  - « Déposez un fichier ici » | ou | « Écrivez votre question », avec le halo ambre au survol et au clavier ;
//  - le glisser-déposer sur toute la page, les trois raccourcis, la mention de confidentialité ;
//  - la flèche du chat (ou Entrée) ouvre toujours la page suivante : le composant transmet la question
//    à onQuestion, et c'est la page appelante qui ouvre l'application et y poursuit la conversation.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { LogoJeanMichel } from "./LogoJeanMichel";
import "./accueil-jean-michel.css";

export type ThemeAccueil = "clair" | "sombre";

export interface AccueilJeanMichelProps {
  /** Prénom affiché dans l'enseigne, sans le point final. */
  prenom?: string;
  /** Thème imposé. Sans valeur, l'accueil suit la classe « dark » posée sur <html> (convention Tailwind et shadcn/ui). */
  theme?: ThemeAccueil;
  /** Les raccourcis sous le bloc : un clic remplit la barre de question. */
  raccourcis?: string[];
  /** Appelé avec les fichiers déposés (n'importe où sur la page) ou choisis avec « Choisir un fichier ». */
  onFichiers?: (fichiers: File[]) => void;
  /** Appelé avec la question envoyée (flèche ou Entrée) : ouvrez ici la page suivante,
   *  l'application, et poursuivez-y la conversation avec cette question. */
  onQuestion?: (question: string) => void;
  /** Appelé par le lien discret du pied de page : entrer dans l'application sans rien déposer
   *  ni poser de question. Sans cette prop, le lien n'est pas rendu. */
  onEntrer?: () => void;
  /** Phrase du pied de page : où partent les documents. À fournir par la page, qui connaît la
   *  destination réglée (IA du poste ou service extérieur). Sans valeur, rien n'est affiché. */
  mention?: string;
  /** Affiche le logo Jean-Michel en haut à gauche (oui par défaut). */
  afficherLogo?: boolean;
}

const RACCOURCIS = ["Relire un contrat", "Trier des CV", "Analyser un devis"];

// géométrie de l'enseigne (unités du dessin SVG)
const LIGNE_DE_BASE = 176;
const CORPS = 158;
const HAUTEUR_MAJUSCULES = 0.7 * CORPS;
const LIGNE_DU_FOND = 96; // la ligne horizontale de la grille, 96 px sous le haut
// la barre de question
const BARRE_MAX = 120;
const BARRE_MARGE = 12;

export function AccueilJeanMichel({
  prenom = "Charlène",
  theme,
  raccourcis = RACCOURCIS,
  onFichiers,
  onQuestion,
  onEntrer,
  mention,
  afficherLogo = true,
}: AccueilJeanMichelProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ids = {
    degrade: `jm-degrade-${uid}`,
    large: `jm-large-${uid}`,
    doux: `jm-doux-${uid}`,
    balayage: `jm-balayage-${uid}`,
    consigne: `jm-consigne-${uid}`,
  };

  /* ------------------------------ thème ------------------------------ */
  const [themeHtml, setThemeHtml] = useState<ThemeAccueil>("clair");
  useEffect(() => {
    if (theme) return;
    const html = document.documentElement;
    // L'application pose son registre sur `data-theme` (« dark » | « light », src/lib/theme-nuit.ts) ;
    // la convention Tailwind/shadcn de ce composant lisait la classe `dark`, qui n'est jamais posée ici.
    // Les deux sont lues : le composant reste autonome, et il suit le thème servi.
    const lire = () =>
      setThemeHtml(
        html.dataset["theme"] === "dark" || html.classList.contains("dark") ? "sombre" : "clair",
      );
    lire();
    const obs = new MutationObserver(lire);
    obs.observe(html, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => obs.disconnect();
  }, [theme]);
  const themeActif = theme ?? themeHtml;
  // la salutation suit le thème : « Bonsoir » en sombre, « Bonjour » en clair
  const salut = themeActif === "sombre" ? "Bonsoir" : "Bonjour";
  const nom = `${prenom}.`;

  /* ------------------------------ l'enseigne ------------------------------ */
  const racine = useRef<HTMLDivElement>(null);
  const colonne = useRef<HTMLElement>(null);
  const enseigne = useRef<SVGSVGElement>(null);
  const tubeSalut = useRef<SVGTextElement>(null);
  const groupeNom = useRef<SVGGElement>(null);
  const tubeNom = useRef<SVGTextElement>(null);
  const balayage = useRef<SVGRectElement>(null);
  const etincelle = useRef<SVGCircleElement>(null);
  const sousTitre = useRef<HTMLParagraphElement>(null);
  const dejaAllume = useRef(false);

  // le titre est centré entre la ligne du fond et le filet au-dessus de « Que puis-je faire pour vous ? »,
  // du haut des majuscules à la ligne de base (la jambe du « j » n'entre pas dans le calcul)
  const centrerTitre = useCallback(() => {
    const sign = enseigne.current,
      sub = sousTitre.current,
      stage = racine.current,
      home = colonne.current;
    if (!sign || !sub || !stage || !home) return;
    sign.style.marginTop = "";
    sign.style.marginBottom = "";
    const r = sign.getBoundingClientRect(),
      vb = sign.viewBox.baseVal;
    if (!r.width || !vb || !vb.width) return;
    const k = r.width / vb.width;
    const hautMaj = r.top + (LIGNE_DE_BASE - HAUTEUR_MAJUSCULES) * k,
      base = r.top + LIGNE_DE_BASE * k;
    const ligne = stage.getBoundingClientRect().top + LIGNE_DU_FOND;
    const filet = home.getBoundingClientRect().top + sub.offsetTop;
    const d = (filet - base - (hautMaj - ligne)) / 2;
    const cs = getComputedStyle(sign);
    sign.style.marginTop = `${parseFloat(cs.marginTop) + d}px`;
    sign.style.marginBottom = `${parseFloat(cs.marginBottom) - d}px`;
  }, []);

  // le prénom suit le salut sur la même ligne ; l'enseigne s'élargit pour contenir les deux mots
  const placerNom = useCallback(() => {
    const sign = enseigne.current,
      tube = tubeSalut.current,
      nomTube = tubeNom.current,
      g = groupeNom.current;
    if (!sign || !tube || !nomTube || !g) return null;
    const bb = tube.getBBox();
    const x = Math.round(bb.x + bb.width + CORPS * 0.26);
    g.querySelectorAll("text").forEach((t) => t.setAttribute("x", String(x)));
    const nb = nomTube.getBBox();
    sign.setAttribute("viewBox", `0 0 ${Math.ceil(nb.x + nb.width + 14)} 240`);
    centrerTitre();
    const y0 = Math.min(bb.y, nb.y),
      y1 = Math.max(bb.y + bb.height, nb.y + nb.height);
    return {
      x: bb.x,
      y: y0,
      width: nb.x + nb.width - bb.x,
      height: y1 - y0,
      largeurSalut: bb.width,
    };
  }, [centrerTitre]);

  // l'enseigne s'écrit d'un seul trait : un balayage de gauche à droite, une étincelle, puis un grésillement
  useLayoutEffect(() => {
    let annule = false,
      raf = 0,
      minuterie = 0;
    const allumer = () => {
      const sign = enseigne.current,
        sweep = balayage.current,
        spark = etincelle.current;
      if (annule || !sign || !sweep || !spark) return;
      sign.classList.remove("jm-flick");
      const bb = placerNom();
      if (!bb) return;
      const x0 = bb.x - 6,
        x1 = bb.x + bb.width + 6;
      sweep.setAttribute("y", String(bb.y - 60));
      sweep.setAttribute("height", String(bb.height + 120));
      sweep.setAttribute("x", String(x0));
      sweep.setAttribute("width", "0");
      spark.setAttribute("cy", String(bb.y + bb.height / 2));
      spark.setAttribute("opacity", "0");
      const duree = 1050 * Math.max(1, bb.width / bb.largeurSalut),
        t0 = performance.now();
      const ease = (t: number) => 1 - Math.pow(1 - t, 2.2);
      const image = (now: number) => {
        if (annule) return;
        const p = Math.min(1, (now - t0) / duree);
        const x = x0 + (x1 - x0) * ease(p);
        sweep.setAttribute("width", String(Math.max(0, x - x0)));
        spark.setAttribute("cx", String(x));
        spark.setAttribute("opacity", p < 0.98 ? "0.9" : "0");
        if (p < 1) raf = requestAnimationFrame(image);
        else {
          spark.setAttribute("opacity", "0");
          minuterie = window.setTimeout(() => sign.classList.add("jm-flick"), 120);
        }
      };
      raf = requestAnimationFrame(image);
      // au changement de salutation, les blocs du dessous rejouent leur entrée
      if (dejaAllume.current && racine.current) {
        racine.current
          .querySelectorAll<HTMLElement>(".jm-sub, .jm-composer, .jm-chips, .jm-foot")
          .forEach((el) => {
            el.style.animation = "none";
            void el.offsetWidth;
            el.style.animation = "";
          });
      }
      dejaAllume.current = true;
    };
    // on attend la police de l'enseigne : ses mesures en dépendent
    const polices = document.fonts;
    if (polices?.load) polices.load(`500 ${CORPS}px "JM Serif"`).then(allumer, allumer);
    else allumer();
    return () => {
      annule = true;
      cancelAnimationFrame(raf);
      clearTimeout(minuterie);
    };
  }, [salut, nom, placerNom]);

  /* ------------------------------ la question ------------------------------ */
  const [question, setQuestion] = useState("");
  const champ = useRef<HTMLTextAreaElement>(null);

  // la barre grandit avec le texte, mais jamais au-delà du rectangle : elle s'arrête à 12 px du bord,
  // puis le texte défile à l'intérieur (la fin de la question, celle qu'on écrit, reste visible)
  const ajusterBarre = useCallback(() => {
    const ask = champ.current;
    if (!ask) return;
    if (!ask.value) {
      ask.style.height = "";
      return;
    }
    let max = BARRE_MAX;
    const bar = ask.closest<HTMLElement>(".dg-chatbar"),
      field = ask.closest<HTMLElement>(".dg-field");
    if (bar && field && getComputedStyle(bar).position === "absolute") {
      const fb = field.getBoundingClientRect(),
        bb = bar.getBoundingClientRect();
      const place =
        fb.bottom -
        parseFloat(getComputedStyle(field).borderBottomWidth) -
        BARRE_MARGE -
        bb.top -
        (bb.height - ask.offsetHeight);
      max = Math.max(36, Math.min(BARRE_MAX, place));
    }
    const aLaFin = ask.selectionEnd === ask.value.length;
    ask.style.height = "auto";
    ask.style.height = `${Math.min(ask.scrollHeight, max)}px`;
    if (aLaFin) ask.scrollTop = ask.scrollHeight;
  }, []);
  useLayoutEffect(ajusterBarre, [question, ajusterBarre]);

  useEffect(() => {
    const auRedimensionnement = () => {
      centrerTitre();
      ajusterBarre();
    };
    window.addEventListener("resize", auRedimensionnement);
    return () => window.removeEventListener("resize", auRedimensionnement);
  }, [centrerTitre, ajusterBarre]);

  // la flèche (ou Entrée) ouvre toujours la page suivante : la question est confiée à la page appelante
  const envoyer = (e?: FormEvent) => {
    e?.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion("");
    onQuestion?.(q);
  };

  const auClavier = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      envoyer();
    }
    if (e.key === "Escape") e.currentTarget.blur();
  };

  // un clic n'importe où dans le rectangle de droite place le curseur dans la barre
  const viserLaBarre = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, textarea")) return;
    e.preventDefault();
    champ.current?.focus();
  };

  const remplir = (texte: string) => {
    setQuestion(texte);
    requestAnimationFrame(() => {
      const ask = champ.current;
      if (!ask) return;
      ask.focus();
      ask.setSelectionRange(texte.length, texte.length);
    });
  };

  /* ------------------------------ les fichiers ------------------------------ */
  const selecteur = useRef<HTMLInputElement>(null);
  const [glisse, setGlisse] = useState(false);
  const transmettre = useCallback(
    (liste: FileList | File[] | null) => {
      const fichiers = liste ? [...liste] : [];
      if (fichiers.length) onFichiers?.(fichiers);
    },
    [onFichiers],
  );
  const choisirUnFichier = () => selecteur.current?.click();

  // un fichier qui survole la page allume la zone de dépôt ; on peut le lâcher n'importe où
  useEffect(() => {
    let profondeur = 0;
    const contientDesFichiers = (e: DragEvent) =>
      !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const entree = (e: DragEvent) => {
      if (!contientDesFichiers(e)) return;
      e.preventDefault();
      if (e.type === "dragenter") profondeur++;
      setGlisse(true);
    };
    const sortie = () => {
      profondeur = Math.max(0, profondeur - 1);
      if (profondeur === 0) setGlisse(false);
    };
    const lacher = (e: DragEvent) => {
      const fichiers = e.dataTransfer ? [...e.dataTransfer.files] : [];
      if (!fichiers.length) return;
      e.preventDefault();
      profondeur = 0;
      setGlisse(false);
      transmettre(fichiers);
    };
    window.addEventListener("dragenter", entree);
    window.addEventListener("dragover", entree);
    window.addEventListener("dragleave", sortie);
    window.addEventListener("drop", lacher);
    return () => {
      window.removeEventListener("dragenter", entree);
      window.removeEventListener("dragover", entree);
      window.removeEventListener("dragleave", sortie);
      window.removeEventListener("drop", lacher);
    };
  }, [transmettre]);

  const pret = question.trim().length > 0;

  return (
    <div
      ref={racine}
      className="jm-accueil"
      data-theme={themeActif}
      data-glisser={glisse ? "oui" : undefined}
    >
      <div className="jm-grille" aria-hidden="true" />

      {afficherLogo && (
        <p className="jm-marque">
          <LogoJeanMichel className="jm-marque__logo" />
          <i />
          assistant documentaire
        </p>
      )}

      <main ref={colonne} className="jm-home">
        <h1 className="jm-sr">
          {salut} {nom}
        </h1>

        <svg
          ref={enseigne}
          className="jm-sign"
          viewBox="0 0 760 240"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id={ids.degrade} x1="0" y1="0" x2="1" y2="0">
              <stop className="jm-g1" offset="0" stopColor="#D98B1C" />
              <stop className="jm-g2" offset=".48" stopColor="#B4700F" />
              <stop className="jm-g3" offset="1" stopColor="#C98A16" />
            </linearGradient>
            <filter id={ids.large} x="-35%" y="-120%" width="170%" height="340%">
              <feGaussianBlur stdDeviation="16" />
            </filter>
            <filter id={ids.doux} x="-30%" y="-90%" width="160%" height="280%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
            <clipPath id={ids.balayage}>
              <rect ref={balayage} x="0" y="-40" width="0" height="320" />
            </clipPath>
          </defs>
          <g clipPath={`url(#${ids.balayage})`}>
            <Neon
              texte={salut}
              degrade={ids.degrade}
              large={ids.large}
              doux={ids.doux}
              x={0}
              tubeRef={tubeSalut}
            />
            {/* le prénom : même tube néon que le salut, allumé dans le même balayage */}
            <g ref={groupeNom}>
              <Neon
                texte={nom}
                degrade={ids.degrade}
                large={ids.large}
                doux={ids.doux}
                tubeRef={tubeNom}
              />
            </g>
          </g>
          <circle ref={etincelle} r="7" cx="0" cy="120" fill="#FFEFD8" opacity="0" />
        </svg>

        <p ref={sousTitre} className="jm-sub">
          Que puis-je faire pour vous ?
        </p>

        <form className="jm-composer" autoComplete="off" onSubmit={envoyer}>
          <div
            className="dg-drop"
            onClick={(e) => {
              if (!(e.target as HTMLElement).closest("button")) choisirUnFichier();
            }}
          >
            <span className="dg-icon" aria-hidden="true">
              <svg
                width="36"
                height="36"
                viewBox="0 0 44 44"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M22 28V8M14 16l8-8 8 8M8 26v6a5 5 0 0 0 5 5h18a5 5 0 0 0 5-5v-6" />
              </svg>
            </span>
            <p className="dg-title">Déposez un fichier ici</p>
            <button type="button" className="dg-btn" onClick={choisirUnFichier}>
              Choisir un fichier
            </button>
          </div>

          <div className="dg-or" aria-hidden="true">
            <span>ou</span>
          </div>

          <div className="dg-ask">
            <div className="dg-field" onMouseDown={viserLaBarre}>
              {/* même trait, même taille que l'icône de dépôt : une bulle de message */}
              <span className="dg-icon" aria-hidden="true">
                <svg
                  width="36"
                  height="36"
                  viewBox="0 0 44 44"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M13 37v-7a5 5 0 0 1-5-5V14a5 5 0 0 1 5-5h18a5 5 0 0 1 5 5v11a5 5 0 0 1-5 5H20zM15 17h14M15 22h9" />
                </svg>
              </span>
              <p className="dg-hint" id={ids.consigne}>
                Écrivez votre question
              </p>
              {/* la barre de chat : on écrit, on envoie (Entrée ou flèche) ; Maj + Entrée passe à la ligne */}
              <div className="dg-chatslot">
                <div className="dg-chatbar">
                  <textarea
                    ref={champ}
                    rows={1}
                    aria-label="Votre question"
                    aria-describedby={ids.consigne}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={auClavier}
                  />
                  <button type="submit" className="dg-send" disabled={!pret} aria-label="Envoyer">
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 18 18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M9 14V4M4.5 8.5 9 4l4.5 4.5" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>

        <div className="jm-chips" role="group" aria-label="Exemples de demande">
          {raccourcis.map((r) => (
            <button key={r} type="button" className="jm-chip" onClick={() => remplir(r)}>
              {r}
            </button>
          ))}
        </div>

        {mention ? <p className="jm-foot">{mention}</p> : null}

        {onEntrer ? (
          <button type="button" className="jm-entrer" onClick={onEntrer}>
            Entrer sans l'assistant <span aria-hidden="true">→</span>
          </button>
        ) : null}
      </main>

      <input
        ref={selecteur}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          transmettre(e.target.files);
          e.target.value = ""; // on peut rechoisir le même fichier
        }}
      />

      {/* le voile qui couvre l'écran pendant qu'un fichier survole la page */}
      <div className="jm-voile" aria-hidden="true">
        <span>Déposez pour pseudonymiser</span>
      </div>
    </div>
  );
}

/* les quatre couches d'un tube néon : lueur large, halo, tube, cœur lumineux */
function Neon({
  texte,
  degrade,
  large,
  doux,
  x,
  tubeRef,
}: {
  texte: string;
  degrade: string;
  large: string;
  doux: string;
  x?: number;
  tubeRef: React.Ref<SVGTextElement>;
}) {
  const commun = { x, y: LIGNE_DE_BASE, fontSize: CORPS, textAnchor: "start" as const };
  return (
    <>
      <text className="bloom" {...commun} stroke={`url(#${degrade})`} filter={`url(#${large})`}>
        {texte}
      </text>
      <text className="halo" {...commun} stroke={`url(#${degrade})`} filter={`url(#${doux})`}>
        {texte}
      </text>
      <text ref={tubeRef} className="tube" {...commun} stroke={`url(#${degrade})`}>
        {texte}
      </text>
      <text className="core" {...commun}>
        {texte}
      </text>
    </>
  );
}

export default AccueilJeanMichel;
