import type { ReactNode } from "react";

// Affichage lisible d'une réponse de l'IA écrite en Markdown simple : titres (#), listes (- ou 1.),
// gras (**…**). Rendu en éléments React (jamais de HTML injecté), le texte reste sélectionnable.

function inline(text: string, key: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={`${key}-${i}`}>{part}</span>
      ),
    );
}

export function SimpleMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    const k = `l${blocks.length}`;
    blocks.push(
      list.ordered ? (
        <ol key={k} className="my-2 list-decimal space-y-1 pl-6">
          {list.items}
        </ol>
      ) : (
        <ul key={k} className="my-2 list-disc space-y-1 pl-6">
          {list.items}
        </ul>
      ),
    );
    list = null;
  };

  text
    .replace(/\r/g, "")
    .split("\n")
    .forEach((raw, i) => {
      const line = raw.trimEnd();
      const key = `b${i}`;
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
      const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (bullet || numbered) {
        const ordered = !bullet;
        if (list && list.ordered !== ordered) flush();
        list ??= { ordered, items: [] };
        list.items.push(<li key={key}>{inline((bullet ?? numbered)![1]!, key)}</li>);
        return;
      }
      flush();
      if (!line.trim()) return;
      if (/^-{3,}$|^\*{3,}$/.test(line.trim())) {
        blocks.push(<hr key={key} className="my-4 border-border" />);
      } else if (heading) {
        const level = heading[1]!.length;
        const cls =
          level <= 2 ? "mt-5 mb-2 font-display text-xl font-semibold" : "mt-4 mb-1 font-semibold";
        blocks.push(
          <p key={key} role="heading" aria-level={Math.min(level + 2, 6)} className={cls}>
            {inline(heading[2]!.replace(/\*\*/g, ""), key)}
          </p>,
        );
      } else {
        blocks.push(
          <p key={key} className="my-2">
            {inline(line, key)}
          </p>,
        );
      }
    });
  flush();
  return <div className="text-sm leading-relaxed">{blocks}</div>;
}
