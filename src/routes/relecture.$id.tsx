import { createFileRoute, Link, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { redirigerSiRhCoupe } from "@/lib/fonctions-coupees";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/AppShell";
import {
  analyzeCandidate,
  getCandidateForReview,
  restoreCandidate,
  trashCandidate,
} from "@/functions/candidates";
import { RESTORABLE_KINDS, applyManualTerms, maskKey, restoreMasking } from "@/lib/anonymize";
import { candidateCode, maskedKindLabels, type MaskedItem } from "@/lib/candidate-types";

export const Route = createFileRoute("/relecture/$id")({
  // Espace RH masqué (lot L4, B9) : voir src/lib/fonctions-coupees.ts.
  beforeLoad: redirigerSiRhCoupe,
  loader: async ({ params }) => {
    const candidate = await getCandidateForReview({ data: params.id });
    if (!candidate) throw notFound();
    return candidate;
  },
  component: ReviewPage,
});

const PLACEHOLDER = /(\[[A-ZÉÈÂ°\- ]+\])/;

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Une relecture par CV : en passant au CV suivant, les choix du précédent ne sont pas repris.
function ReviewPage() {
  const c = Route.useLoaderData();
  return <Review key={c.id} c={c} />;
}

type ReviewData = NonNullable<Awaited<ReturnType<typeof getCandidateForReview>>>;
type MaskedGroup = { key: string; original: string; kind: MaskedItem["kind"]; count: number };

function Review({ c }: { c: ReviewData }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [terms, setTerms] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  // Éléments signalés comme masqués à tort (clés maskKey) : ils seront transmis en clair.
  const initialRestored = useMemo(
    () => [...new Set(c.maskedItems.filter((i) => i.restored).map((i) => maskKey(i.original)))],
    [c.maskedItems],
  );
  const [restored, setRestored] = useState<string[]>(initialRestored);
  const unchanged =
    restored.length === initialRestored.length &&
    restored.every((k) => initialRestored.includes(k));
  const base = useMemo(
    () =>
      unchanged
        ? { masked: c.maskedText, items: c.maskedItems }
        : restoreMasking(c.originalText, c.fileName, c.maskedItems, restored),
    [unchanged, c.maskedText, c.maskedItems, c.originalText, c.fileName, restored],
  );
  const preview = useMemo(() => applyManualTerms(base.masked, terms).masked, [base.masked, terms]);
  const maskedCount = base.items.filter((i) => !i.restored).length;

  // Éléments masqués regroupés (« AESH » et « AESh » ne font qu'un), avec leur nombre d'occurrences.
  const groups = useMemo(() => {
    const map = new Map<string, MaskedGroup>();
    for (const item of c.maskedItems) {
      if (item.original.length < 2) continue;
      const key = maskKey(item.original);
      const group = map.get(key);
      if (group) group.count += item.restored ? 0 : 1;
      else
        map.set(key, {
          key,
          original: item.original,
          kind: item.kind,
          count: item.restored ? 0 : 1,
        });
    }
    return [...map.values()];
  }, [c.maskedItems]);
  const restorable = groups.filter((g) => RESTORABLE_KINDS.has(g.kind));
  const alwaysMasked = [
    ...new Set(
      groups
        .filter((g) => !RESTORABLE_KINDS.has(g.kind))
        .map((g) => maskedKindLabels[g.kind].toLowerCase()),
    ),
  ];

  const originals = useMemo(
    () =>
      [...new Set(c.maskedItems.map((i) => i.original).filter((o) => o.length >= 2))].sort(
        (a, b) => b.length - a.length,
      ),
    [c.maskedItems],
  );
  // Dans la version transmise : les balises, et les éléments rétablis en clair (surlignés).
  const restoredOriginals = useMemo(
    () =>
      [
        ...new Set(
          c.maskedItems
            .filter((i) => restored.includes(maskKey(i.original)))
            .map((i) => i.original),
        ),
      ].sort((a, b) => b.length - a.length),
    [c.maskedItems, restored],
  );
  const previewPattern = useMemo(
    () =>
      restoredOriginals.length
        ? new RegExp(
            `(${PLACEHOLDER.source.slice(1, -1)}|${restoredOriginals.map(escapeRegExp).join("|")})`,
          )
        : PLACEHOLDER,
    [restoredOriginals],
  );

  function toggleRestored(key: string) {
    setRestored((all) => (all.includes(key) ? all.filter((k) => k !== key) : [...all, key]));
  }

  function addTerm(value: string) {
    const term = value.trim();
    if (term.length < 2 || terms.includes(term)) return;
    setTerms((t) => [...t, term]);
    setDraft("");
  }

  async function validate() {
    setBusy(true);
    try {
      const { score } = await analyzeCandidate({
        data: { id: c.id, extraTerms: terms, restoreTerms: restored },
      });
      toast.success(`${candidateCode(c.seq)} analysé : ${score}/100.`);
      if (c.nextId) await navigate({ to: "/relecture/$id", params: { id: c.nextId } });
      else await navigate({ to: "/candidats/$id", params: { id: c.id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "L'analyse a échoué.");
      await router.invalidate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <Link to="/import" className="text-sm text-muted-foreground hover:text-foreground">
        ← Réception des CV
      </Link>
      <header className="mt-4 mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm uppercase tracking-[0.18em] text-primary">
            Relecture de l'anonymisation · {c.campaignTitle}
          </p>
          <h1 className="font-mono text-4xl font-semibold tracking-tight">
            {candidateCode(c.seq)}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {c.fileName} ·{" "}
            <a
              href={`/api/cv/${c.id}`}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              ouvrir le fichier d'origine
            </a>
          </p>
        </div>
        <StatusBadge status={c.status} />
      </header>

      {c.error && (
        <p role="alert" className="mb-6 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Dernière tentative : {c.error}
        </p>
      )}
      {c.leaks.length > 0 && (
        <p role="alert" className="mb-6 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Attention, ces données semblent encore visibles : {c.leaks.join(", ")}. Ajoutez-les
          ci-dessous.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <figure className="rounded-lg border border-border bg-card p-6">
          <figcaption className="mb-4 text-xs uppercase tracking-[0.18em] text-muted-foreground">
            CV reçu · {maskedCount} élément{maskedCount > 1 ? "s" : ""} masqué
            {maskedCount > 1 ? "s" : ""}
          </figcaption>
          <Highlighted
            text={c.originalText}
            pattern={
              originals.length
                ? new RegExp(`(${originals.map(escapeRegExp).join("|")})`, "g")
                : null
            }
            markClass={(part) =>
              restored.includes(maskKey(part))
                ? "bg-warning/30"
                : "bg-destructive/10 line-through decoration-destructive/60"
            }
          />
        </figure>
        <figure className="rounded-lg border-2 border-primary/40 bg-card p-6">
          <figcaption className="mb-4 text-xs uppercase tracking-[0.18em] text-primary">
            Version transmise à l'analyse
          </figcaption>
          <Highlighted
            text={preview}
            pattern={previewPattern}
            markClass={(part) =>
              part.startsWith("[")
                ? "bg-primary/10 font-mono text-sm text-primary"
                : "bg-warning/30"
            }
          />
        </figure>
      </div>

      {restorable.length > 0 && (
        <section
          aria-labelledby="restore-title"
          className="mt-8 rounded-lg border border-border bg-card p-6"
        >
          <h2 id="restore-title" className="font-display text-xl font-semibold">
            Signaler une erreur de masquage
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Un élément a été masqué alors que ce n'est pas une donnée personnelle (un métier comme «
            ADV », un diplôme comme « NDRC »…) ? Cochez-le : il sera transmis en clair à l'analyse.
            Ne cochez jamais un nom, une adresse ou une autre information qui permet d'identifier la
            personne.
          </p>
          <ul className="mt-4 space-y-2">
            {restorable.map((g) => {
              const on = restored.includes(g.key);
              return (
                <li key={g.key}>
                  <label
                    className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${on ? "border-warning bg-warning/15" : "border-border"}`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggleRestored(g.key)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{g.original}</span>
                      <span className="block text-muted-foreground">
                        {maskedKindLabels[g.kind]}
                        {g.count > 1 ? ` · masqué ${g.count} fois` : ""}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-xs font-medium ${on ? "text-warning-foreground" : "text-muted-foreground"}`}
                    >
                      {on ? "Erreur de masquage : transmis en clair" : "Masqué"}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {alwaysMasked.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Toujours masqués, car inutiles à l'analyse : {alwaysMasked.join(", ")}.
            </p>
          )}
        </section>
      )}

      <section
        aria-labelledby="extra-title"
        className="mt-8 rounded-lg border border-border bg-card p-6"
      >
        <h2 id="extra-title" className="font-display text-xl font-semibold">
          Masquer d'autres éléments
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Un nom, une ville ou un détail permet encore d'identifier la personne ? Ajoutez-le ici, ou
          sélectionnez-le dans la version transmise puis cliquez sur « Masquer la sélection ».
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addTerm(draft);
              }
            }}
            placeholder="Mot ou expression à masquer"
            aria-label="Mot ou expression à masquer"
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <button
            type="button"
            onClick={() => addTerm(draft)}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-secondary"
          >
            Masquer
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => addTerm(window.getSelection()?.toString() ?? "")}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-secondary"
          >
            Masquer la sélection
          </button>
        </div>
        {terms.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {terms.map((t) => (
              <li
                key={t}
                className="flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-sm"
              >
                {t}
                <button
                  type="button"
                  onClick={() => setTerms((all) => all.filter((x) => x !== t))}
                  className="ml-1 text-muted-foreground hover:text-foreground"
                  aria-label={`Ne plus masquer ${t}`}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={validate}
          disabled={busy || c.status === "en_analyse"}
          className="rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {busy
            ? "Analyse en cours (environ 20 secondes)…"
            : c.status === "analyse"
              ? "Relancer l'analyse"
              : "Valider et analyser"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            try {
              await trashCandidate({ data: c.id });
              toast.success(`${candidateCode(c.seq)} mis à la corbeille.`, {
                action: {
                  label: "Annuler",
                  onClick: () =>
                    void restoreCandidate({ data: c.id }).then(() => router.invalidate()),
                },
              });
              await navigate({ to: "/import" });
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "L'opération a échoué.");
            }
          }}
          className="text-sm font-medium text-muted-foreground hover:text-destructive hover:underline"
        >
          Mettre à la corbeille
        </button>
      </div>
    </AppShell>
  );
}

function Highlighted({
  text,
  pattern,
  markClass,
}: {
  text: string;
  pattern: RegExp | null;
  markClass: string | ((part: string) => string);
}) {
  const parts = pattern ? text.split(pattern) : [text];
  return (
    <p className="max-h-[32rem] overflow-y-auto whitespace-pre-line text-sm leading-relaxed">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark
            key={i}
            className={`rounded px-0.5 ${typeof markClass === "string" ? markClass : markClass(part)}`}
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}
