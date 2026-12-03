import { zodResolver } from "@hookform/resolvers/zod";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Coque } from "@/components/jm/Coque";
import { VisiteReglages } from "@/components/jm/VisiteReglages";
import { enregistrerPreference, lirePreference, type PreferenceTheme } from "@/lib/theme-nuit";
import { CriterionDialog } from "@/components/CampaignDialogs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { resetDemo } from "@/functions/demo";
import { syncGmailNow, testGmail } from "@/functions/gmail";
import {
  getSettingsPage,
  saveCriteres,
  saveGmail,
  saveNotation,
  saveIa,
  saveOrganisation,
  saveSecurite,
  testAi,
} from "@/functions/settings";
import { AxesEditor } from "@/components/AxesEditor";
import { criterionKindLabels } from "@/lib/campaign-schema";
import {
  gmailFrequencies,
  gmailFrequencyLabels,
  organisationSchema,
  securiteSchema,
  type AiProvider,
  type DefaultCriterion,
  type GmailFrequency,
  type PublicSettings,
  type SecretInfo,
  type SetupItem,
  type TestResult,
} from "@/lib/settings-schema";

export const Route = createFileRoute("/parametres")({
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw redirect({ to: "/" });
  },
  loader: () => getSettingsPage(),
  component: SettingsPage,
});

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "L'enregistrement a échoué.";
}

const sectionAnchors: Record<SetupItem["section"], string> = {
  organisation: "#organisation",
  ia: "#ia",
  criteres: "#criteres",
  gmail: "#gmail",
  securite: "#securite",
  utilisateurs: "/utilisateurs",
  campagnes: "/",
};

function SettingsPage() {
  const { settings, setup, demoAvailable } = Route.useLoaderData();
  const done = setup.filter((s) => s.done).length;

  return (
    <Coque
      commandes={
        <>
          <header className="jm-panneau__tete">
            <span className="jm-panneau__avatar" aria-hidden="true">
              JM
            </span>
            <span>
              <b>Mise en service</b>
              <i>
                {done} / {setup.length} étapes terminées
              </i>
            </span>
          </header>
          <div className="jm-panneau__corps">
            <ul className="jm-etapes">
              {setup.map((item) => {
                const target = sectionAnchors[item.section];
                return (
                  <li key={item.id} data-fait={item.done}>
                    <span className="jm-etapes__point" aria-hidden="true">
                      {item.done ? "✓" : "·"}
                    </span>
                    <span>
                      <span className="jm-sr">{item.done ? "Terminé : " : "À faire : "}</span>
                      {target.startsWith("#") ? (
                        <a href={target} className="jm-etapes__lien">
                          {item.label}
                        </a>
                      ) : (
                        <Link
                          to={target === "/" ? "/" : "/utilisateurs"}
                          className="jm-etapes__lien"
                        >
                          {item.label}
                        </Link>
                      )}
                      <em>{item.detail}</em>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      }
    >
      <p className="jm-bord__head">
        Réglages <span>· {settings.organisation.name}</span>
      </p>
      <p className="jm-fiche__aide">
        Renseignez chaque information dès que vous l'avez : l'outil s'en sert immédiatement, sans
        autre intervention.
      </p>

      <div className="jm-fiches">
        <ApparenceSection />
        <OrganisationSection settings={settings} />
        <IaSection settings={settings} />
        <CriteresSection settings={settings} />
        <NotationSection settings={settings} />
        <GmailSection settings={settings} />
        <SecuriteSection settings={settings} />
        {demoAvailable && <DemoSection />}
      </div>

      <VisiteReglages />
    </Coque>
  );
}

/**
 * Registre d'affichage. La coque suit l'heure (sombre de 18 h à 6 h) ; ce réglage permet de la
 * contredire sans toucher à l'heure du poste — utile en démonstration de jour, ou pour relire
 * un écran dans l'autre registre.
 */
function ApparenceSection() {
  const [preference, setPreference] = useState<PreferenceTheme>("auto");

  // La préférence vit dans ce navigateur : on ne la lit qu'après le montage, sinon le rendu
  // serveur et le rendu client divergeraient et la page clignoterait.
  useEffect(() => setPreference(lirePreference()), []);

  function choisir(valeur: PreferenceTheme) {
    setPreference(valeur);
    enregistrerPreference(valeur);
  }

  return (
    <SectionCard
      id="apparence"
      title="Apparence"
      description="La pièce s'assombrit d'elle-même de 18 h à 6 h. Choisissez un registre fixe si vous préférez ne pas la suivre — le choix reste sur cet ordinateur."
    >
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Registre d'affichage</legend>
        {(
          [
            {
              value: "auto",
              label: "Automatique",
              help: "Sombre de 18 h à 6 h, clair le reste du temps.",
            },
            { value: "clair", label: "Clair", help: "Papier et encre, quelle que soit l'heure." },
            {
              value: "sombre",
              label: "Sombre",
              help: "La pièce de nuit, quelle que soit l'heure.",
            },
          ] as const
        ).map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
          >
            <input
              type="radio"
              name="theme-preference"
              value={option.value}
              checked={preference === option.value}
              onChange={() => choisir(option.value)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="block text-xs text-muted-foreground">{option.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </SectionCard>
  );
}

function SectionCard({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="jm-fiche jm-form">
      <h2 id={`${id}-title`} className="jm-fiche__titre">
        {title}
      </h2>
      <p className="jm-fiche__aide">{description}</p>
      <div className="jm-fiche__corps">{children}</div>
    </section>
  );
}

function useRefresh() {
  const router = useRouter();
  return async (message: string) => {
    await router.invalidate();
    toast.success(message);
  };
}

function TestBadge({ result }: { result: TestResult | null }) {
  if (!result) return null;
  return (
    <p className={`text-sm ${result.ok ? "text-success" : "text-destructive"}`} role="status">
      {result.ok ? "✓" : "✗"} {result.message}{" "}
      <span className="text-muted-foreground">
        ({format(new Date(result.at), "d MMM yyyy à HH:mm", { locale: fr })})
      </span>
    </p>
  );
}

// Champ secret : jamais réaffiché ; on peut seulement le remplacer ou l'effacer.
function SecretField({
  id,
  label,
  info,
  value,
  onChange,
  replacing,
  onReplace,
  onClear,
  help,
}: {
  id: string;
  label: string;
  info: SecretInfo;
  value: string;
  onChange: (v: string) => void;
  replacing: boolean;
  onReplace: () => void;
  onClear: () => void;
  help?: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {info.set && !replacing ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-md bg-secondary px-3 py-1.5">
            Enregistré{info.hint ? ` (se termine par ${info.hint})` : ""}
            {info.source === "environnement" ? " · fichier de configuration" : ""}
          </span>
          <button
            type="button"
            onClick={onReplace}
            className="font-medium text-primary hover:underline"
          >
            Remplacer
          </button>
          {info.source === "parametres" && (
            <button
              type="button"
              onClick={onClear}
              className="font-medium text-muted-foreground hover:text-destructive hover:underline"
            >
              Effacer
            </button>
          )}
        </div>
      ) : (
        <Input
          id={id}
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="max-w-md font-mono"
        />
      )}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

function OrganisationSection({ settings }: { settings: PublicSettings }) {
  const refresh = useRefresh();
  const form = useForm<z.infer<typeof organisationSchema>>({
    resolver: zodResolver(organisationSchema),
    defaultValues: settings.organisation,
  });
  return (
    <SectionCard
      id="organisation"
      title="Organisation"
      description="Le nom affiché dans l'outil et le contexte transmis à l'IA pour adapter ses analyses et ses questions d'entretien."
    >
      <Form {...form}>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(async (values) => {
            try {
              await saveOrganisation({ data: values });
              await refresh("Organisation enregistrée.");
            } catch (error) {
              toast.error(errorMessage(error));
            }
          })}
        >
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Nom de l'organisation</FormLabel>
                <FormControl>
                  <Input className="max-w-md" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="aiContext"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Contexte métier pour l'IA</FormLabel>
                <FormControl>
                  <textarea
                    rows={3}
                    {...field}
                    className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </FormControl>
                <p className="text-xs text-muted-foreground">
                  Type de structures, postes recrutés, exigences particulières. Ne mettez aucune
                  donnée personnelle.
                </p>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Enregistrer
          </Button>
        </form>
      </Form>
    </SectionCard>
  );
}

function IaSection({ settings }: { settings: PublicSettings }) {
  const refresh = useRefresh();
  const [provider, setProvider] = useState<AiProvider>(settings.ia.provider);
  const [assistantProvider, setAssistantProvider] = useState<AiProvider>(
    settings.ia.assistantProvider,
  );
  const [model, setModel] = useState(settings.ia.model);
  const [apiKey, setApiKey] = useState("");
  const [ollamaUrl, setOllamaUrl] = useState(settings.ia.ollamaUrl);
  const [ollamaModel, setOllamaModel] = useState(settings.ia.ollamaModel);
  const [replacing, setReplacing] = useState(!settings.ia.apiKey.set);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  // Le test porte sur les réglages enregistrés : on le propose une fois les changements enregistrés.
  const unsaved =
    provider !== settings.ia.provider ||
    assistantProvider !== settings.ia.assistantProvider ||
    model !== settings.ia.model ||
    ollamaUrl !== settings.ia.ollamaUrl ||
    ollamaModel !== settings.ia.ollamaModel ||
    !!apiKey.trim();
  const canTest = !unsaved && (settings.ia.provider === "ollama" || settings.ia.apiKey.set);

  // Téléchargement du modèle local : suivi par EventSource sur /api/ia/modele.
  const [telechargement, setTelechargement] = useState<{
    actif: boolean;
    percent: number;
    statut: string;
    erreur: boolean;
  } | null>(null);
  const source = useRef<EventSource | null>(null);
  useEffect(() => () => source.current?.close(), []);

  function telechargerModele() {
    source.current?.close();
    setTelechargement({ actif: true, percent: 0, statut: "Connexion à Ollama…", erreur: false });
    const flux = new EventSource("/api/ia/modele");
    source.current = flux;

    flux.onmessage = (evenement) => {
      const donnees = JSON.parse(evenement.data) as {
        status?: string;
        percent?: number;
        done?: boolean;
        erreur?: boolean;
      };
      if (donnees.erreur) {
        flux.close();
        setTelechargement({
          actif: false,
          percent: 0,
          statut: donnees.status ?? "Le téléchargement a échoué.",
          erreur: true,
        });
        return;
      }
      setTelechargement((precedent) => ({
        actif: !donnees.done,
        percent: donnees.percent ?? precedent?.percent ?? 0,
        statut: donnees.status ?? precedent?.statut ?? "",
        erreur: false,
      }));
      if (donnees.done) {
        flux.close();
        void refresh("Modèle téléchargé.");
      }
    };

    flux.onerror = () => {
      flux.close();
      setTelechargement((precedent) =>
        precedent?.percent === 100
          ? precedent
          : {
              actif: false,
              percent: precedent?.percent ?? 0,
              statut: "La connexion s'est interrompue. Relancez le téléchargement.",
              erreur: true,
            },
      );
    };
  }

  async function save(extra: { clearApiKey?: boolean } = {}) {
    setBusy("save");
    try {
      await saveIa({
        data: {
          provider,
          assistantProvider,
          model,
          ollamaUrl,
          ollamaModel,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...extra,
        },
      });
      setApiKey("");
      setReplacing(false);
      await refresh("Réglages de l'IA enregistrés.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SectionCard
      id="ia"
      title="Intelligence artificielle"
      description={
        <>
          L'IA qui répond aux demandes du Sas et analyse les CV. Dans les deux cas, seuls des textes
          pseudonymisés lui sont confiés. Les consignes dictées dans une campagne sont reconnues sur
          cet ordinateur quand le navigateur le permet (Chrome ou Edge récents) ; sinon, elles sont
          transcrites par OpenAI (modèle « gpt-transcribe »), ou se tapent au clavier. L'outil ne
          conserve pas les enregistrements.
        </>
      }
    >
      <div className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">IA utilisée</legend>
          {(
            [
              {
                value: "ollama",
                label: "Mistral en local (Ollama), réglage par défaut",
                help: "Le modèle tourne sur cet ordinateur : aucun texte ne quitte le poste. Plus lent, surtout sans carte graphique.",
              },
              {
                value: "openai",
                label: "OpenAI (clé API)",
                help: "Plus rapide et plus précis. Le texte pseudonymisé est envoyé à OpenAI, qui ne conserve pas les réponses.",
              },
            ] as const
          ).map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
            >
              <input
                type="radio"
                name="ai-provider"
                value={option.value}
                checked={provider === option.value}
                onChange={() => setProvider(option.value)}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="block text-xs text-muted-foreground">{option.help}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">IA de l'assistant Jean Michel</legend>
          <p className="text-xs text-muted-foreground">
            Réglée à part : l'assistant enchaîne plusieurs étapes, ce qui est long en local. Dans
            les deux cas, seuls des textes pseudonymisés et validés lui sont confiés.
          </p>
          {(
            [
              { value: "ollama", label: "Mistral en local (Ollama), réglage par défaut" },
              { value: "openai", label: "OpenAI (clé API ci-dessous)" },
            ] as const
          ).map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-3 rounded-md border p-3 has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
            >
              <input
                type="radio"
                name="assistant-provider"
                value={option.value}
                checked={assistantProvider === option.value}
                onChange={() => setAssistantProvider(option.value)}
              />
              <span className="text-sm font-medium">{option.label}</span>
            </label>
          ))}
        </fieldset>

        {(provider === "ollama" || assistantProvider === "ollama") && (
          <div className="space-y-4 rounded-md border border-dashed p-4">
            <div className="space-y-2">
              <label htmlFor="ollama-model" className="block text-sm font-medium">
                Modèle local
              </label>
              <Input
                id="ollama-model"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                className="max-w-xs font-mono"
                aria-describedby="ollama-model-help"
              />
              <p id="ollama-model-help" className="text-xs text-muted-foreground">
                Nom du modèle dans Ollama. Par défaut « mistral:7b » (environ 4,4 Go). « qwen2.5:3b
                » (environ 2 Go) tient dans 4 Go de mémoire vidéo et répond plus vite sur un petit
                poste ; le choix entre les deux reste à confirmer. Pour l'installer :{" "}
                <code className="font-mono">ollama pull {ollamaModel || "mistral:7b"}</code>
              </p>
            </div>
            <div className="space-y-2">
              <label htmlFor="ollama-url" className="block text-sm font-medium">
                Adresse d'Ollama
              </label>
              <Input
                id="ollama-url"
                value={ollamaUrl}
                onChange={(e) => setOllamaUrl(e.target.value)}
                className="max-w-xs font-mono"
                aria-describedby="ollama-url-help"
              />
              <p id="ollama-url-help" className="text-xs text-muted-foreground">
                Ollama doit tourner sur cet ordinateur : seules les adresses locales sont acceptées.
              </p>
            </div>
          </div>
        )}

        <p className="text-sm font-medium">
          Clé OpenAI{" "}
          <span className="font-normal text-muted-foreground">
            {provider === "ollama" && assistantProvider === "ollama"
              ? "(facultative : seulement pour la consigne vocale, ou pour repasser sur OpenAI)"
              : ""}
          </span>
        </p>
        <SecretField
          id="openai-key"
          label="Clé API OpenAI"
          info={settings.ia.apiKey}
          value={apiKey}
          onChange={setApiKey}
          replacing={replacing}
          onReplace={() => setReplacing(true)}
          onClear={() => void save({ clearApiKey: true })}
          help="Elle commence par « sk- ». Elle se crée sur platform.openai.com, rubrique API keys."
        />
        <div className="space-y-2">
          <label htmlFor="openai-model" className="block text-sm font-medium">
            Modèle OpenAI
          </label>
          <Input
            id="openai-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="max-w-xs font-mono"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy !== null} onClick={() => void save()}>
            {busy === "save" ? "Enregistrement…" : "Enregistrer"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null || !canTest}
            title={unsaved ? "Enregistrez d'abord les changements." : undefined}
            onClick={async () => {
              setBusy("test");
              try {
                const result = await testAi();
                await refresh(result.ok ? "Test réussi." : "Le test a échoué.");
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "test" ? "Test en cours…" : "Tester"}
          </Button>
        </div>

        {(provider === "ollama" || assistantProvider === "ollama") && (
          <div className="space-y-2 rounded-md border border-dashed p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(telechargement?.actif) || unsaved}
                title={unsaved ? "Enregistrez d'abord les changements." : undefined}
                onClick={telechargerModele}
              >
                {telechargement?.actif ? "Téléchargement en cours…" : "Télécharger le modèle"}
              </Button>
              <span className="text-xs text-muted-foreground">
                « {settings.ia.ollamaModel} » est récupéré par Ollama et rangé dans son dossier de
                modèles, sur cet ordinateur. Comptez plusieurs minutes selon la connexion.
              </span>
            </div>
            {telechargement && (
              <div className="space-y-1" role="status" aria-live="polite">
                <div
                  className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={telechargement.percent}
                  aria-label="Téléchargement du modèle local"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${telechargement.percent}%` }}
                  />
                </div>
                <p
                  className={`text-xs ${telechargement.erreur ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {telechargement.statut}
                  {telechargement.actif ? ` — ${telechargement.percent} %` : ""}
                </p>
              </div>
            )}
          </div>
        )}

        <TestBadge result={settings.ia.lastTest} />
      </div>
    </SectionCard>
  );
}

// Axes de score recopiés dans chaque nouvelle campagne (modifiables ensuite campagne par campagne).
function NotationSection({ settings }: { settings: PublicSettings }) {
  const refresh = useRefresh();
  return (
    <SectionCard
      id="notation"
      title="Axes de notation par défaut"
      description={
        <>
          Les axes notés par l'IA et leur pondération pour les nouvelles campagnes. Chaque campagne
          peut ensuite les adapter ; les campagnes existantes ne changent pas.
        </>
      }
    >
      <div className="max-w-md">
        <AxesEditor
          key={JSON.stringify(settings.notation.axes)}
          initial={settings.notation.axes}
          description="Ajoutez, retirez ou réglez les axes (total de 100 %)."
          onSave={async (axes) => {
            await saveNotation({ data: { axes } });
            await refresh("Axes de notation enregistrés.");
          }}
        />
      </div>
    </SectionCard>
  );
}

function CriteresSection({ settings }: { settings: PublicSettings }) {
  const refresh = useRefresh();
  const [items, setItems] = useState<DefaultCriterion[]>(settings.criteres.items);
  const [equivalences, setEquivalences] = useState(settings.criteres.equivalences);
  const [busy, setBusy] = useState(false);

  return (
    <SectionCard
      id="criteres"
      title="Critères par défaut des nouvelles campagnes"
      description="Ils sont copiés dans chaque nouvelle campagne, où ils restent modifiables. Les campagnes existantes ne changent pas."
    >
      <ul className="divide-y divide-border rounded-md border border-border">
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <input
              type="checkbox"
              aria-label={`Activer « ${c.label} »`}
              checked={c.enabled}
              onChange={() =>
                setItems(items.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x)))
              }
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{c.label}</p>
              <p className="text-muted-foreground">
                {criterionKindLabels[c.kind]} · {c.value || "—"}
                {c.eliminatory && " · éliminatoire"}
              </p>
            </div>
            <CriterionDialog
              title="Modifier le critère"
              defaultValues={{
                kind: c.kind,
                label: c.label,
                value: c.value,
                eliminatory: c.eliminatory,
              }}
              onSubmit={async (values) => {
                setItems(items.map((x, j) => (j === i ? { ...x, ...values } : x)));
              }}
              trigger={
                <button type="button" className="font-medium text-primary hover:underline">
                  Modifier<span className="sr-only"> {c.label}</span>
                </button>
              }
            />
            <button
              type="button"
              onClick={() => setItems(items.filter((_, j) => j !== i))}
              className="font-medium text-muted-foreground hover:text-destructive hover:underline"
            >
              Retirer<span className="sr-only"> {c.label}</span>
            </button>
          </li>
        ))}
        {items.length === 0 && (
          <li className="p-3 text-sm text-muted-foreground">Aucun critère par défaut.</li>
        )}
      </ul>
      <CriterionDialog
        title="Ajouter un critère par défaut"
        onSubmit={async (values) => {
          setItems([...items, { ...values, enabled: true }]);
        }}
        trigger={
          <button type="button" className="mt-3 text-sm font-medium text-primary hover:underline">
            + Ajouter un critère
          </button>
        }
      />
      <div className="mt-6 space-y-2">
        <label htmlFor="equivalences" className="block text-sm font-medium">
          Diplômes acceptés à la place du diplôme demandé
        </label>
        <textarea
          id="equivalences"
          rows={2}
          value={equivalences}
          onChange={(e) => setEquivalences(e.target.value)}
          placeholder="Ex. : DE d'auxiliaire de puériculture, DE d'éducateur de jeunes enfants"
          className="w-full max-w-2xl rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <p className="text-xs text-muted-foreground">
          Transmis à l'IA avec chaque critère de diplôme, dans toutes les campagnes : un candidat
          titulaire de l'un d'eux ne sera pas éliminé sur ce critère.
        </p>
      </div>
      <Button
        type="button"
        className="mt-4"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await saveCriteres({ data: { items, equivalences } });
            await refresh("Critères par défaut enregistrés.");
          } catch (error) {
            toast.error(errorMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Enregistrement…" : "Enregistrer"}
      </Button>
      {!settings.criteres.reviewed && (
        <p className="mt-2 text-xs text-muted-foreground">
          Valeurs proposées par défaut : relisez-les puis enregistrez pour valider cette étape.
        </p>
      )}
    </SectionCard>
  );
}

function GmailSection({ settings }: { settings: PublicSettings }) {
  const refresh = useRefresh();
  const g = settings.gmail;
  const [address, setAddress] = useState(g.address);
  const [password, setPassword] = useState("");
  const [replacing, setReplacing] = useState(!g.appPassword.set);
  const [frequency, setFrequency] = useState<GmailFrequency>(g.frequency);
  const [importedLabel, setImportedLabel] = useState(g.importedLabel);
  const [busy, setBusy] = useState<"save" | "test" | "sync" | null>(null);

  async function save(extra: { clearAppPassword?: boolean } = {}) {
    setBusy("save");
    try {
      await saveGmail({
        data: {
          address,
          frequency,
          importedLabel,
          ...(password.trim() ? { appPassword: password } : {}),
          ...extra,
        },
      });
      setPassword("");
      setReplacing(false);
      await refresh("Boîte Gmail enregistrée.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SectionCard
      id="gmail"
      title="Boîte Gmail"
      description={
        <>
          Les CV reçus par e-mail sont importés depuis le libellé indiqué dans chaque campagne. La
          connexion utilise un <strong>mot de passe d'application</strong> Google (pas le mot de
          passe habituel) : il faut activer la validation en 2 étapes sur le compte, puis en créer
          un sur myaccount.google.com/apppasswords.
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="gmail-address" className="block text-sm font-medium">
            Adresse de la boîte
          </label>
          <Input
            id="gmail-address"
            type="email"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="recrutement@exemple.fr"
            className="max-w-md"
          />
        </div>
        <SecretField
          id="gmail-password"
          label="Mot de passe d'application"
          info={g.appPassword}
          value={password}
          onChange={setPassword}
          replacing={replacing}
          onReplace={() => setReplacing(true)}
          onClear={() => void save({ clearAppPassword: true })}
          help="16 lettres fournies par Google, avec ou sans espaces."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="gmail-frequency" className="block text-sm font-medium">
              Import automatique
            </label>
            <select
              id="gmail-frequency"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as GmailFrequency)}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm"
            >
              {gmailFrequencies.map((f) => (
                <option key={f} value={f}>
                  {gmailFrequencyLabels[f]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="gmail-imported-label" className="block text-sm font-medium">
              Libellé ajouté après import
            </label>
            <Input
              id="gmail-imported-label"
              value={importedLabel}
              onChange={(e) => setImportedLabel(e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy !== null} onClick={() => void save()}>
            {busy === "save" ? "Enregistrement…" : "Enregistrer"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null || !g.address || !g.appPassword.set}
            onClick={async () => {
              setBusy("test");
              try {
                const result = await testGmail();
                await refresh(result.ok ? "Connexion réussie." : "La connexion a échoué.");
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "test" ? "Connexion…" : "Tester la connexion"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null || !g.lastTest?.ok}
            onClick={async () => {
              setBusy("sync");
              try {
                const summary = await syncGmailNow();
                await refresh(summary.message);
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "sync" ? "Import en cours…" : "Importer depuis Gmail"}
          </Button>
        </div>
        <TestBadge result={g.lastTest} />
        {g.labels.length > 0 && (
          <div className="text-sm">
            <p className="font-medium">Libellés trouvés dans la boîte</p>
            <p className="mt-1 flex flex-wrap gap-2">
              {g.labels.map((l) => (
                <span key={l} className="rounded-full bg-secondary px-2 py-0.5 font-mono text-xs">
                  {l}
                </span>
              ))}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Choisissez-en un dans chaque campagne (« Modifier la campagne »).
            </p>
          </div>
        )}
        {g.lastSync && (
          <p className="text-sm text-muted-foreground">
            Dernier import : {format(new Date(g.lastSync.at), "d MMM yyyy à HH:mm", { locale: fr })}{" "}
            · {g.lastSync.message}
          </p>
        )}
      </div>
    </SectionCard>
  );
}

function SecuriteSection({ settings }: { settings: PublicSettings }) {
  const refresh = useRefresh();
  const form = useForm<z.infer<typeof securiteSchema>>({
    resolver: zodResolver(securiteSchema),
    defaultValues: settings.securite,
  });
  return (
    <SectionCard
      id="securite"
      title="Conservation et sécurité"
      description="Durée de conservation des CV et de l'historique (RGPD : 24 mois au plus pour un candidat non retenu), et protection des comptes."
    >
      <Form {...form}>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(async (values) => {
            try {
              await saveSecurite({ data: values });
              await refresh("Réglages enregistrés.");
            } catch (error) {
              toast.error(errorMessage(error));
            }
          })}
        >
          <FormField
            control={form.control}
            name="retentionMonths"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Durée de conservation (mois)</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    className="w-28"
                    value={field.value}
                    onChange={(e) => field.onChange(Number(e.target.value))}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="require2fa"
            render={({ field }) => (
              <FormItem className="flex items-start gap-3 space-y-0">
                <FormControl>
                  <input
                    type="checkbox"
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                  />
                </FormControl>
                <div>
                  <FormLabel>Double authentification obligatoire</FormLabel>
                  <p className="text-sm text-muted-foreground">
                    Un compte qui ne l'a pas encore configurée est dirigé vers « Mon compte » à sa
                    prochaine connexion. Configurez-la d'abord sur votre propre compte.
                  </p>
                </div>
              </FormItem>
            )}
          />
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Enregistrer
          </Button>
        </form>
      </Form>
    </SectionCard>
  );
}

function DemoSection() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <SectionCard
      id="demo"
      title="Données de démonstration"
      description="Disponible uniquement sur la base de développement, jamais en production. Remplace les campagnes, CV et historique par un jeu de CV fictifs ; les comptes et les paramètres sont conservés."
    >
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" disabled={busy}>
            {busy ? "Réinitialisation en cours (environ 3 minutes)…" : "Réinitialiser la démo"}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Réinitialiser les données de démonstration ?</AlertDialogTitle>
            <AlertDialogDescription>
              Toutes les campagnes, tous les CV et tout l'historique actuels seront supprimés, puis
              remplacés par 12 CV fictifs dont 9 analysés par l'IA (quelques centimes).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setBusy(true);
                try {
                  const summary = await resetDemo();
                  await router.invalidate();
                  toast.success(summary.message);
                } catch (error) {
                  toast.error(errorMessage(error));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Réinitialiser
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  );
}
