import type { SasGroup } from "@/lib/sas";

// Zone de preuve de l'écran « Vérifier » : les extraits du document autour de l'entité choisie,
// jeton surligné. Ce n'est pas une visionneuse de pages — c'est de quoi trancher « Dupont est-il
// une personne ou une entreprise ? » sans quitter l'écran. Les positions viennent du pipeline
// (src/lib/pseudonymize.ts) et les extraits sont découpés côté serveur : le texte entier ne
// descend jamais dans le navigateur.

function surligner(extrait: string, jeton: string) {
  const at = extrait.indexOf(jeton);
  if (at < 0) return extrait;
  return (
    <>
      {extrait.slice(0, at)}
      <mark className="jm-preuve__jeton">{jeton}</mark>
      {extrait.slice(at + jeton.length)}
    </>
  );
}

export function ZonePreuve({
  groupe,
  nombre,
}: {
  groupe: SasGroup | undefined;
  // Nombre total de groupes, pour distinguer « tout est décidé » de « rien à montrer ».
  nombre: number;
}) {
  if (!groupe) {
    return (
      <p className="jm-preuve__vide">
        {nombre === 0
          ? "Aucune entité repérée dans ce document."
          : "Choisissez une entité à droite : ses extraits s'affichent ici."}
      </p>
    );
  }

  return (
    <div className="jm-preuve">
      <p className="jm-preuve__entete">
        <b>{groupe.originals.join(" / ")}</b>
        <span className="jm-preuve__etiquette">[{groupe.label}]</span>
        <span className="jm-preuve__compte">
          {groupe.occurrences.length} extrait{groupe.occurrences.length > 1 ? "s" : ""}
          {groupe.count > groupe.occurrences.length ? ` · ${groupe.count} au total` : ""}
        </span>
      </p>
      <ul className="jm-preuve__liste">
        {groupe.occurrences.map((occurrence) => (
          <li key={`${occurrence.start}-${occurrence.end}`} className="jm-preuve__extrait">
            {surligner(occurrence.excerpt, occurrence.token)}
          </li>
        ))}
      </ul>
      {groupe.count > groupe.occurrences.length ? (
        <p className="jm-preuve__note">
          Les {groupe.occurrences.length} premiers extraits sont montrés ; l'étiquette remplace les{" "}
          {groupe.count} occurrences.
        </p>
      ) : null}
    </div>
  );
}
