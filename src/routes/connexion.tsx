import { zodResolver } from "@hookform/resolvers/zod";
import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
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
import { createFirstUser, definirModeSession, getSetupState } from "@/functions/auth";
import { authClient, safeRedirect } from "@/lib/auth-client";
import {
  LOGIN_CODE_MINUTES,
  MIN_PASSWORD_LENGTH,
  loginSchema,
  newUserSchema,
  type LoginValues,
  type NewUserValues,
} from "@/lib/user-schema";

export const Route = createFileRoute("/connexion")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  beforeLoad: ({ context, search }) => {
    if (context.user) throw redirect({ href: safeRedirect(search.redirect) });
  },
  loader: () => getSetupState(),
  head: () => ({
    meta: [{ name: "description", content: "Connexion à l'espace de recrutement." }],
  }),
  component: LoginPage,
});

function LoginPage() {
  const { hasUsers, poste } = Route.useLoaderData();
  const { orgName } = Route.useRouteContext();
  const search = Route.useSearch();
  const router = useRouter();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);

  async function finish() {
    await router.invalidate();
    await navigate({ href: safeRedirect(search.redirect), replace: true });
  }

  // Sortie de secours du mode démonstration : rend la main au compte Windows du poste.
  async function revenirAuPoste() {
    await definirModeSession({ data: { mode: "poste" } });
    await router.invalidate();
    await navigate({ to: "/", replace: true });
  }

  async function signIn(email: string, password: string) {
    setError(null);
    const { data, error: failure } = await authClient.signIn.email({ email, password });
    if (failure) {
      setError(
        failure.status === 429
          ? "Trop de tentatives. Patientez une minute avant de réessayer."
          : "Adresse e-mail ou mot de passe incorrect.",
      );
      return;
    }
    // Double authentification active : le mot de passe est bon, il reste le code.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setNeedsCode(true);
      return;
    }
    await finish();
  }

  return (
    <div className="jm-seuil">
      <main className="jm-seuil__carte jm-auth">
        <p className="jm-seuil__marque">
          <span aria-hidden="true">✦</span> Jean Michel
        </p>
        <h1 className="jm-seuil__titre">Bonjour.</h1>
        <p className="jm-seuil__sous">
          {orgName} · cette application travaille sur cet ordinateur
        </p>
        <div className="jm-seuil__boite">
          {needsCode ? (
            <CodeForm
              onDone={finish}
              onError={setError}
              onRestart={(message) => {
                setNeedsCode(false);
                setError(message);
              }}
            />
          ) : hasUsers ? (
            <LoginForm onSubmit={(v) => signIn(v.email, v.password)} />
          ) : (
            <FirstUserForm
              onSubmit={async (v) => {
                try {
                  await createFirstUser({ data: v });
                } catch (e) {
                  setError(e instanceof Error ? e.message : "La création du compte a échoué.");
                  return;
                }
                await signIn(v.email, v.password);
              }}
            />
          )}
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          {poste && (
            <p className="mt-5 text-center text-sm text-muted-foreground">
              Démonstration terminée ?{" "}
              <button type="button" onClick={revenirAuPoste} className="jm-lien underline">
                Revenir à la session de cet ordinateur
              </button>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

// Le mot de passe a été validé il y a plus de 10 minutes : la connexion est à recommencer.
const EXPIRED = "Délai dépassé : saisissez de nouveau votre adresse e-mail et votre mot de passe.";

type AuthFailure = { status: number; code?: string | undefined; message?: string | undefined };

function CodeForm({
  onDone,
  onError,
  onRestart,
}: {
  onDone: () => Promise<void>;
  onError: (message: string | null) => void;
  onRestart: (message: string) => void;
}) {
  const [code, setCode] = useState("");
  // Code de l'application du téléphone, ou code envoyé à l'adresse e-mail de secours.
  const [method, setMethod] = useState<"app" | "email">("app");
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState(false);

  function failed(error: AuthFailure, message: string) {
    if (error.code === "INVALID_TWO_FACTOR_COOKIE") return onRestart(EXPIRED);
    if (error.status === 429) {
      return onError("Trop de tentatives. Patientez quelques minutes avant de réessayer.");
    }
    onError(message);
  }

  async function sendEmailCode() {
    setBusy(true);
    onError(null);
    const { error } = await authClient.twoFactor.sendOtp();
    setBusy(false);
    if (error) {
      if (error.code === "NO_BACKUP_EMAIL" && error.message) return onError(error.message);
      return failed(error, "L'envoi du code a échoué : réessayez dans un instant.");
    }
    setMethod("email");
    setCode("");
  }

  async function verify() {
    setBusy(true);
    onError(null);
    const value = code.replace(/\s+/g, "");
    const { error } =
      method === "email"
        ? await authClient.twoFactor.verifyOtp({ code: value, trustDevice: trust })
        : await authClient.twoFactor.verifyTotp({ code: value, trustDevice: trust });
    setBusy(false);
    if (error) {
      if (error.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") {
        return onError("Trop d'essais avec ce code : demandez-en un nouveau.");
      }
      return failed(
        error,
        method === "email"
          ? "Code incorrect ou expiré. Vous pouvez demander un nouveau code."
          : "Code incorrect.",
      );
    }
    await onDone();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
    >
      <div>
        <h1 className="font-display text-2xl font-semibold">Vérification</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {method === "email"
            ? `Saisissez le code à 6 chiffres envoyé à votre adresse e-mail de secours. Il est valable ${LOGIN_CODE_MINUTES} minutes ; pensez à regarder dans les courriers indésirables.`
            : "Saisissez le code à 6 chiffres affiché par votre application d'authentification."}
        </p>
      </div>
      <label htmlFor="login-code" className="sr-only">
        Code à 6 chiffres
      </label>
      <Input
        id="login-code"
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="font-mono"
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={trust}
          onChange={(e) => setTrust(e.target.checked)}
          className="h-4 w-4 accent-[var(--primary)]"
        />
        Ne plus demander de code sur cet ordinateur pendant 30 jours
      </label>
      <Button
        type="submit"
        className="w-full"
        disabled={busy || code.replace(/\s+/g, "").length < 6}
      >
        {busy ? "Patientez…" : "Valider"}
      </Button>
      <div className="space-y-2 text-sm">
        {method === "app" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendEmailCode()}
            className="text-left font-medium text-primary hover:underline disabled:opacity-50"
          >
            Je n'ai pas mon téléphone : recevoir un code sur mon e-mail de secours
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendEmailCode()}
              className="block font-medium text-primary hover:underline disabled:opacity-50"
            >
              Recevoir un nouveau code
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod("app");
                setCode("");
                onError(null);
              }}
              className="block font-medium text-primary hover:underline"
            >
              Utiliser l'application d'authentification
            </button>
          </>
        )}
      </div>
    </form>
  );
}

function LoginForm({ onSubmit }: { onSubmit: (v: LoginValues) => Promise<void> }) {
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <h1 className="font-display text-2xl font-semibold">Connexion</h1>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Adresse e-mail</FormLabel>
              <FormControl>
                <Input type="email" autoComplete="email" autoFocus {...field} />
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
              <FormLabel>Mot de passe</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="current-password" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Connexion…" : "Se connecter"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Mot de passe oublié ? Demandez à un·e collègue de vous en définir un nouveau depuis la
          page « Utilisateurs ».
        </p>
      </form>
    </Form>
  );
}

function FirstUserForm({ onSubmit }: { onSubmit: (v: NewUserValues) => Promise<void> }) {
  const form = useForm<NewUserValues>({
    resolver: zodResolver(newUserSchema),
    defaultValues: { name: "", email: "", password: "" },
  });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Premier démarrage</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Créez votre compte. Vous pourrez ensuite ajouter vos collègues depuis la page «
            Utilisateurs ».
          </p>
        </div>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Nom affiché</FormLabel>
              <FormControl>
                <Input autoComplete="name" autoFocus {...field} />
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
                <Input type="email" autoComplete="email" {...field} />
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
              <FormLabel>Mot de passe ({MIN_PASSWORD_LENGTH} caractères minimum)</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="new-password" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Création…" : "Créer mon compte"}
        </Button>
      </form>
    </Form>
  );
}
