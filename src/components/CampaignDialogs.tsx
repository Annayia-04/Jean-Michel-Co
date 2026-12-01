import { zodResolver } from "@hookform/resolvers/zod";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { listGmailLabels } from "@/functions/gmail";
import {
  campaignFormSchema,
  campaignStatuses,
  criterionFormSchema,
  criterionKindLabels,
  criterionKinds,
  profilesLabel,
  shortlistSizes,
  type CampaignFormInput,
  type CampaignFormValues,
  type CriterionFormValues,
} from "@/lib/campaign-schema";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm";

export function CampaignFormDialog({
  trigger,
  title,
  description,
  submitLabel,
  defaultValues,
  showStatus = false,
  onSubmit,
  extraActions,
  gmailLabels = [],
}: {
  trigger: ReactNode;
  title: string;
  description?: string;
  submitLabel: string;
  defaultValues: CampaignFormValues;
  showStatus?: boolean;
  onSubmit: (values: CampaignFormValues) => Promise<void>;
  extraActions?: ReactNode;
  // Dernière liste connue des libellés Gmail, affichée en attendant la liste à jour.
  gmailLabels?: string[];
}) {
  const [open, setOpen] = useState(false);
  const form = useForm<CampaignFormInput, unknown, CampaignFormValues>({
    resolver: zodResolver(campaignFormSchema),
    defaultValues,
  });
  // Libellés relevés dans la boîte Gmail à chaque ouverture de la fenêtre (bouton « Actualiser »).
  const [labels, setLabels] = useState<{
    configured: boolean;
    list: string[];
    warning: string | null;
    loading: boolean;
  }>({ configured: true, list: gmailLabels, warning: null, loading: false });

  async function loadLabels() {
    setLabels((l) => ({ ...l, loading: true, warning: null }));
    try {
      const result = await listGmailLabels();
      setLabels({
        configured: result.configured,
        list: result.labels,
        warning: result.warning,
        loading: false,
      });
    } catch (error) {
      console.error(error);
      setLabels((l) => ({
        ...l,
        loading: false,
        warning: "Impossible de relever les libellés pour le moment.",
      }));
    }
  }

  async function submit(values: CampaignFormValues) {
    try {
      await onSubmit(values);
      setOpen(false);
    } catch (error) {
      console.error(error);
      toast.error("L'enregistrement a échoué. Réessayez dans un instant.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          form.reset(defaultValues);
          void loadLabels();
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Intitulé du poste</FormLabel>
                  <FormControl>
                    <Input placeholder="Auxiliaire de puériculture" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="team"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Équipe</FormLabel>
                    <FormControl>
                      <Input placeholder="Section des bébés" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="location"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lieu</FormLabel>
                    <FormControl>
                      <Input placeholder="Vendargues" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="gmailLabel"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Libellé Gmail</FormLabel>
                  <div className="flex gap-2">
                    <FormControl>
                      <select
                        className={`${selectClass} font-mono`}
                        disabled={!labels.configured && !field.value}
                        {...field}
                      >
                        <option value="">Aucun libellé (pas d'import Gmail)</option>
                        {labels.list.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                        {field.value && !labels.list.includes(field.value) && (
                          <option value={field.value}>
                            {field.value} (introuvable dans la boîte)
                          </option>
                        )}
                      </select>
                    </FormControl>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={labels.loading || !labels.configured}
                      onClick={() => void loadLabels()}
                    >
                      {labels.loading ? "Actualisation…" : "Actualiser"}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {!labels.configured
                      ? "La boîte Gmail n'est pas encore configurée (Paramètres › Boîte Gmail)."
                      : labels.loading
                        ? "Relevé des libellés de la boîte Gmail…"
                        : (labels.warning ??
                          "Les CV reçus avec ce libellé sont importés dans la campagne.")}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="shortlistSize"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Profils à faire ressortir</FormLabel>
                    <FormControl>
                      <select
                        className={selectClass}
                        {...field}
                        value={String(field.value)}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      >
                        {shortlistSizes.map((n) => (
                          <option key={n} value={n}>
                            {profilesLabel(n)}
                          </option>
                        ))}
                      </select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {showStatus && (
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Statut</FormLabel>
                      <FormControl>
                        <select className={selectClass} {...field}>
                          {campaignStatuses.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              <div>{extraActions}</div>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Enregistrement…" : submitLabel}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

const valuePlaceholders: Record<CriterionFormValues["kind"], string> = {
  experience_min: "2 ans",
  inactivite_max: "12 mois",
  diplome: "DE d'auxiliaire de puériculture",
  libre: "PSC1 / SST",
};

export function CriterionDialog({
  trigger,
  title,
  defaultValues = { kind: "libre", label: "", value: "", eliminatory: false },
  onSubmit,
}: {
  trigger: ReactNode;
  title: string;
  defaultValues?: CriterionFormValues;
  onSubmit: (values: CriterionFormValues) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const form = useForm<CriterionFormValues>({
    resolver: zodResolver(criterionFormSchema),
    defaultValues,
  });
  const kind = form.watch("kind");

  async function submit(values: CriterionFormValues) {
    try {
      await onSubmit(values);
      setOpen(false);
    } catch (error) {
      console.error(error);
      toast.error("L'enregistrement a échoué. Réessayez dans un instant.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset(defaultValues);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
          <DialogDescription>
            Les critères servent au pré-tri automatique des CV de cette campagne.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <FormField
              control={form.control}
              name="kind"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Type de critère</FormLabel>
                  <FormControl>
                    <select
                      className={selectClass}
                      {...field}
                      onChange={(e) => {
                        const next = e.target.value as CriterionFormValues["kind"];
                        const label = form.getValues("label");
                        // Pré-remplit le nom tant que l'utilisateur ne l'a pas personnalisé.
                        if (!label || label === criterionKindLabels[field.value]) {
                          form.setValue("label", next === "libre" ? "" : criterionKindLabels[next]);
                        }
                        field.onChange(next);
                      }}
                    >
                      {criterionKinds.map((k) => (
                        <option key={k} value={k}>
                          {criterionKindLabels[k]}
                        </option>
                      ))}
                    </select>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="label"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nom affiché</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Valeur attendue</FormLabel>
                  <FormControl>
                    <Input placeholder={valuePlaceholders[kind]} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="eliminatory"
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
                    <FormLabel>Critère éliminatoire</FormLabel>
                    <p className="text-sm text-muted-foreground">
                      Un CV qui ne le remplit pas ne peut pas figurer parmi les meilleurs profils.
                    </p>
                  </div>
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
