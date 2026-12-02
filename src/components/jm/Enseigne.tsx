import { useEffect, useRef } from "react";

/*
 * L'enseigne « Bonjour » : quatre couches de texte superposées (bloom, halo, tube, core) et un
 * balayage d'allumage, à l'identique de docs/02-ux-ui/prototypes/jean-michel.html.
 * Le viewBox, les épaisseurs de trait, les flous et la chronologie viennent de la maquette :
 * 760 × 240 unités, texte de 158, balayage de 1 050 ms une seule fois.
 * Les identifiants SVG sont préfixés `jm-` pour ne pas entrer en collision avec la page.
 */

const DUREE = 1050;

function ease(t: number) {
  return 1 - Math.pow(1 - t, 2.2);
}

export function Enseigne({ texte }: { texte: string }) {
  const tube = useRef<SVGTextElement>(null);
  const balayage = useRef<SVGRectElement>(null);
  const etincelle = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const mot = tube.current;
    const rect = balayage.current;
    const spark = etincelle.current;
    if (!mot || !rect || !spark) return;

    const boite = mot.getBBox();
    const x1 = Math.ceil(boite.x + boite.width + 6);
    rect.setAttribute("y", String(boite.y - 60));
    rect.setAttribute("height", String(boite.height + 120));
    spark.setAttribute("cy", String(boite.y + boite.height / 2));

    // Le mouvement est la seule animation de l'écran : il s'éteint avec `prefers-reduced-motion`.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      rect.setAttribute("width", String(x1));
      spark.setAttribute("opacity", "0");
      return;
    }

    let frame = 0;
    const debut = performance.now();
    const animer = (maintenant: number) => {
      const t = Math.min(1, (maintenant - debut) / DUREE);
      const x = ease(t) * x1;
      rect.setAttribute("width", String(x));
      spark.setAttribute("cx", String(x));
      spark.setAttribute("opacity", t > 0.02 && t < 0.98 ? "0.9" : "0");
      if (t < 1) frame = requestAnimationFrame(animer);
    };
    frame = requestAnimationFrame(animer);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <svg
      className="jm-sign"
      viewBox="0 0 760 240"
      role="presentation"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="jm-tube" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#D98B1C" />
          <stop offset=".48" stopColor="#B4700F" />
          <stop offset="1" stopColor="#C98A16" />
        </linearGradient>
        <filter id="jm-large" x="-35%" y="-120%" width="170%" height="340%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
        <filter id="jm-doux" x="-30%" y="-90%" width="160%" height="280%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <clipPath id="jm-balayage">
          <rect ref={balayage} x="0" y="-40" width="0" height="320" />
        </clipPath>
      </defs>
      <g clipPath="url(#jm-balayage)">
        <text className="jm-bloom" x="0" y="176" fontSize="158" stroke="url(#jm-tube)">
          {texte}
        </text>
        <text className="jm-halo" x="0" y="176" fontSize="158" stroke="url(#jm-tube)">
          {texte}
        </text>
        <text ref={tube} className="jm-tube" x="0" y="176" fontSize="158" stroke="url(#jm-tube)">
          {texte}
        </text>
        <text className="jm-core" x="0" y="176" fontSize="158">
          {texte}
        </text>
      </g>
      <circle ref={etincelle} r="7" cx="0" cy="120" fill="#FFEFD8" opacity="0" />
    </svg>
  );
}
