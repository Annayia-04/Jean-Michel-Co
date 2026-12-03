import { zodResolver } from "@hookform/resolvers/zod";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AppShell } from "@/components/AppShell";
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
import {
  createUser,
  deleteUser,
  listUsers,
  resetUserPassword,
  resetUserTwoFactor,
  setUserRole,
} from "@/functions/auth";
import {
  MIN_PASSWORD_LENGTH,
  createUserSchema,
  roleLabels,
  userRoles,
  type CreateUserValues,
  type UserRole,
} from "@/lib/user-schema";

export const Route = createFileRoute("/utilisateurs")({
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw redirect({ to: "/" });
  },
  loader: () => listUsers(),
  head: () => ({
    meta: [{ name: "description", content: "Comptes ayant accès à l'espace de recrutement." }],
  }),
  component: UsersPage,
});

// Mot de passe provisoire lisible (sans caractères ambigus comme 0/O ou l/1).
function generatePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "L'opération a échoué.";
}

function UsersPage() {
  const users = Route.useLoaderData();
  const { user: me } = Route.useRouteContext();
  const router = useRouter();

  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
        Utilisateurs
      </h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Les recruteurs ont tous les mêmes droits : campagnes, CV, suivi et historique.
        L'administrateur gère en plus les paramètres et les comptes.
      </p>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_320px]">
        <section aria-labelledby="list-title">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 id="list-title" className="font-display text-2xl font-semibold">
              {users.length} {users.length > 1 ? "comptes" : "compte"}
            </h2>
            <UserFormDialog
              onCreated={async () => {
                await router.invalidate();
              }}
            />
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="font-medium">
                    {u.name}
                    {u.id === me?.id && (
                      <span className="ml-2 text-sm text-muted-foreground">(vous)</span>
                    )}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {u.email} · ajouté le {format(u.createdAt, "d MMM yyyy", { locale: fr })}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">
                      {roleLabels[u.role]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-medium ${u.twoFactorEnabled ? "bg-success/15 text-success" : "bg-warning/20 text-warning-foreground"}`}
                    >
                      {u.twoFactorEnabled
                        ? "Double authentification configurée"
                        : "Sans double authentification"}
                    </span>
                    {u.hasBackupEmail && (
                      <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">
                        E-mail de secours
                      </span>
                    )}
                  </p>
                </div>
                {u.id !== me?.id && (
                  <div className="flex flex-wrap items-center gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <span className="sr-only">Rôle de {u.name}</span>
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          try {
                            await setUserRole({
                              data: { id: u.id, role: e.target.value as UserRole },
                            });
                            await router.invalidate();
                            toast.success("Rôle modifié.");
                          } catch (error) {
                            toast.error(errorMessage(error));
                          }
                        }}
                        className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
                      >
                        {userRoles.map((r) => (
                          <option key={r} value={r}>
                            {roleLabels[r]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <ResetPasswordDialog userId={u.id} name={u.name} />
                    {u.twoFactorEnabled && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <button
                            type="button"
                            className="font-medium text-primary hover:underline"
                          >
                            Réinitialiser la double authentification
                            <span className="sr-only"> de {u.name}</span>
                          </button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              Réinitialiser la double authentification de {u.name} ?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              À utiliser si cette personne a perdu son téléphone et ne peut pas
                              recevoir de code sur son e-mail de secours. Elle sera déconnectée et
                              configurera de nouveau la double authentification à sa prochaine
                              connexion.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={async () => {
                                try {
                                  await resetUserTwoFactor({ data: { id: u.id } });
                                  await router.invalidate();
                                  toast.success("Double authentification réinitialisée.");
                                } catch (error) {
                                  toast.error(errorMessage(error));
                                }
                              }}
                            >
                              Réinitialiser
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <button
                          type="button"
                          className="font-medium text-muted-foreground hover:text-destructive hover:underline"
                        >
                          Supprimer<span className="sr-only"> {u.name}</span>
                        </button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Supprimer le compte de {u.name} ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Cette personne ne pourra plus se connecter. Les campagnes ne sont pas
                            affectées.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={async () => {
                              try {
                                await deleteUser({ data: { id: u.id } });
                                await router.invalidate();
                                toast.success("Compte supprimé.");
                              } catch (error) {
                                toast.error(errorMessage(error));
                              }
                            }}
                          >
                            Supprimer
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <aside className="h-fit rounded-lg bg-secondary p-5 text-sm">
          <h2 className="font-display text-lg font-semibold">Mot de passe et sécurité</h2>
          <p className="mt-2 text-muted-foreground">
            Chaque personne change son mot de passe, configure la double authentification et son
            e-mail de secours depuis sa page « Mon compte ». Téléphone perdu sans e-mail de secours
            : utilisez « Réinitialiser la double authentification » sur son compte.
          </p>
          <Link
            to="/mon-compte"
            className="mt-3 inline-block font-medium text-primary hover:underline"
          >
            Ouvrir Mon compte
          </Link>
        </aside>
      </div>
    </AppShell>
  );
}

function PasswordField({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-2">
      {children}
      <Button type="button" variant="outline" onClick={() => onChange(generatePassword())}>
        Générer
      </Button>
      {value && (
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            toast.success("Mot de passe copié.");
          }}
        >
          Copier
        </Button>
      )}
    </div>
  );
}

function UserFormDialog({ onCreated }: { onCreated: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const form = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", password: "", role: "recruteur" },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next)
          form.reset({ name: "", email: "", password: generatePassword(), role: "recruteur" });
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Ajouter une personne
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Ajouter une personne</DialogTitle>
          <DialogDescription>
            Transmettez-lui son mot de passe provisoire de vive voix ou par un canal sûr ; elle
            pourra le changer depuis « Mon compte ».
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(async (values) => {
              try {
                await createUser({ data: values });
                await onCreated();
                toast.success(`Compte de ${values.name} créé.`);
                setOpen(false);
              } catch (error) {
                toast.error(errorMessage(error));
              }
            })}
            className="space-y-4"
          >
            <FormField
              control={form.control}
              name="name"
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
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Adresse e-mail</FormLabel>
                  <FormControl>
                    <Input type="email" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mot de passe provisoire</FormLabel>
                  <PasswordField value={field.value} onChange={field.onChange}>
                    <FormControl>
                      <Input className="font-mono" autoComplete="off" {...field} />
                    </FormControl>
                  </PasswordField>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="role"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Rôle</FormLabel>
                  <div className="flex flex-wrap gap-4 text-sm">
                    {userRoles.map((r) => (
                      <label key={r} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="role"
                          value={r}
                          checked={field.value === r}
                          onChange={() => field.onChange(r)}
                          className="h-4 w-4 accent-[var(--primary)]"
                        />
                        {roleLabels[r]}
                      </label>
                    ))}
                  </div>
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Création…" : "Créer le compte"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

const resetSchema = z.object({
  password: z.string().min(MIN_PASSWORD_LENGTH, `Au moins ${MIN_PASSWORD_LENGTH} caractères.`),
});

function ResetPasswordDialog({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const form = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "" },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset({ password: generatePassword() });
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className="font-medium text-primary hover:underline">
          Nouveau mot de passe<span className="sr-only"> pour {name}</span>
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">
            Nouveau mot de passe pour {name}
          </DialogTitle>
          <DialogDescription>
            L'ancien mot de passe cesse de fonctionner et {name} est déconnecté·e de tous ses
            appareils.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(async ({ password }) => {
              try {
                await resetUserPassword({ data: { id: userId, password } });
                toast.success("Mot de passe modifié.");
                setOpen(false);
              } catch (error) {
                toast.error(errorMessage(error));
              }
            })}
            className="space-y-4"
          >
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mot de passe provisoire</FormLabel>
                  <PasswordField value={field.value} onChange={field.onChange}>
                    <FormControl>
                      <Input className="font-mono" autoComplete="off" {...field} />
                    </FormControl>
                  </PasswordField>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
