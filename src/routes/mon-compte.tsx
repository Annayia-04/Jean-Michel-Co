import { createFileRoute, useRouter } from "@tanstack/react-router";
import QRCode from "qrcode";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ChangeOwnPassword } from "@/components/ChangeOwnPassword";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmBackupEmail, removeBackupEmail, sendBackupEmailCode } from "@/functions/account";
import { authClient } from "@/lib/auth-client";
import { LOGIN_CODE_MINUTES, backupEmailSchema, roleLabels } from "@/lib/user-schema";

export const Route = createFileRoute("/mon-compte")({
  component: AccountPage,
});

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "L'opération a échoué.";
}

function passwordError(failure: { code?: string | undefined }) {
  return failure.code === "INVALID_PASSWORD"
    ? "Mot de passe incorrect."
    : "L'opération a échoué : réessayez.";
}

function AccountPage() {
  const { user, require2fa } = Route.useRouteContext();
  if (!user) return null;
  const mustConfigure = require2fa && !user.twoFactorEnabled;

  return (
    <AppShell>
      <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">Mon compte</h1>
      <p className="mt-3 text-muted-foreground">
        {user.name} · {user.email} · {roleLabels[user.role]}
      </p>
      {mustConfigure && (
        <p
          role="alert"
          className="mt-6 max-w-2xl rounded-md bg-warning/20 p-4 text-sm text-warning-foreground"
        >
          La double authentification est obligatoire chez votre organisation. Configurez-la
          ci-dessous pour accéder au reste de l'application.
        </p>
      )}
      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_360px]">
        <div className="space-y-10">
          <TwoFactorSection
            enabled={user.twoFactorEnabled}
            required={require2fa}
            hasBackupEmail={!!user.backupEmail}
          />
          <BackupEmailSection current={user.backupEmail} />
        </div>
        <aside>
          <ChangeOwnPassword />
        </aside>
      </div>
    </AppShell>
  );
}

function TwoFactorSection({
  enabled,
  required,
  hasBackupEmail,
}: {
  enabled: boolean;
  required: boolean;
  hasBackupEmail: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "scan">("idle");
  const [password, setPassword] = useState("");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // Crée la clé de l'application et affiche le QR code à scanner.
  async function start() {
    const { data, error: failure } = await authClient.twoFactor.enable({ password });
    if (failure || !data || !("totpURI" in data) || !data.totpURI) {
      setError(failure ? passwordError(failure) : "L'opération a échoué : réessayez.");
      return;
    }
    setPassword("");
    setSecret(new URL(data.totpURI).searchParams.get("secret") ?? "");
    setQr(await QRCode.toDataURL(data.totpURI, { margin: 1, width: 220 }));
    setStep("scan");
  }

  // Nouveau téléphone : l'ancienne clé est effacée, puis une nouvelle est créée.
  async function changePhone() {
    const { error: failure } = await authClient.twoFactor.disable({ password });
    if (failure) {
      setError(passwordError(failure));
      return;
    }
    await router.invalidate();
    await start();
  }

  async function verify() {
    const { error: failure } = await authClient.twoFactor.verifyTotp({
      code: code.replace(/\s+/g, ""),
    });
    if (failure) {
      setError("Code incorrect. Vérifiez que l'heure du téléphone est à jour, puis réessayez.");
      return;
    }
    setCode("");
    setStep("idle");
    toast.success("Double authentification configurée.");
    await router.invalidate();
  }

  async function disable() {
    const { error: failure } = await authClient.twoFactor.disable({ password });
    if (failure) {
      setError(passwordError(failure));
      return;
    }
    setPassword("");
    toast.success("Double authentification désactivée.");
    await router.invalidate();
  }

  return (
    <section aria-labelledby="mfa-title" className="rounded-lg border border-border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="mfa-title" className="font-display text-2xl font-semibold">
          Double authentification
        </h2>
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${enabled ? "bg-success/15 text-success" : "bg-warning/20 text-warning-foreground"}`}
        >
          {enabled ? "Configurée" : "Non configurée"}
        </span>
      </div>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        En plus du mot de passe, un code à 6 chiffres affiché par une application sur votre
        téléphone (Google Authenticator, Microsoft Authenticator…) est demandé à la connexion.
      </p>

      {step === "scan" ? (
        <div className="mt-6 grid gap-6 sm:grid-cols-[220px_1fr]">
          <img
            src={qr}
            alt="QR code à scanner avec l'application d'authentification"
            width={220}
            height={220}
            className="rounded-md border border-border bg-white"
          />
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5">
              <li>Ouvrez l'application d'authentification sur votre téléphone.</li>
              <li>Ajoutez un compte en scannant ce QR code.</li>
              <li>Saisissez le code à 6 chiffres affiché.</li>
            </ol>
            <p className="text-muted-foreground">
              Impossible de scanner ? Saisissez cette clé dans l'application :{" "}
              <span className="break-all font-mono text-foreground">{secret}</span>
            </p>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(verify);
              }}
            >
              <label htmlFor="totp-code" className="sr-only">
                Code à 6 chiffres
              </label>
              <Input
                id="totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123 456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-36 font-mono"
              />
              <Button type="submit" disabled={busy || code.replace(/\s+/g, "").length < 6}>
                {busy ? "Vérification…" : "Valider"}
              </Button>
            </form>
          </div>
        </div>
      ) : (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(enabled ? changePhone : start);
          }}
        >
          {enabled && !hasBackupEmail && (
            <p className="max-w-xl rounded-md bg-accent p-3 text-sm text-accent-foreground">
              Enregistrez aussi une adresse e-mail de secours ci-dessous : elle vous permettra de
              vous connecter si vous n'avez pas votre téléphone.
            </p>
          )}
          <label htmlFor="mfa-password" className="block text-sm font-medium">
            Mot de passe actuel (pour confirmer)
          </label>
          <Input
            id="mfa-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="max-w-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant={enabled ? "outline" : "default"}
              disabled={busy || !password}
            >
              {busy
                ? "Préparation…"
                : enabled
                  ? "Changer de téléphone"
                  : "Configurer la double authentification"}
            </Button>
            {enabled && !required && (
              <Button
                type="button"
                variant="outline"
                disabled={busy || !password}
                onClick={() => void run(disable)}
              >
                Désactiver
              </Button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

// Adresse qui reçoit un code de connexion quand le téléphone n'est pas disponible.
function BackupEmailSection({ current }: { current: string | null }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "code">("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    const parsed = backupEmailSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Adresse e-mail invalide.");
      return;
    }
    await sendBackupEmailCode({ data: parsed.data });
    setEmail(parsed.data.email);
    setPassword("");
    setCode("");
    setStep("code");
  }

  async function confirm() {
    await confirmBackupEmail({ data: { code: code.replace(/\s+/g, "") } });
    setStep("idle");
    setEmail("");
    setCode("");
    toast.success("Adresse e-mail de secours enregistrée.");
    await router.invalidate();
  }

  async function remove() {
    await removeBackupEmail({ data: { password } });
    setPassword("");
    toast.success("Adresse e-mail de secours retirée.");
    await router.invalidate();
  }

  return (
    <section aria-labelledby="backup-title" className="rounded-lg border border-border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="backup-title" className="font-display text-2xl font-semibold">
          E-mail de secours
        </h2>
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${current ? "bg-success/15 text-success" : "bg-warning/20 text-warning-foreground"}`}
        >
          {current ? "Enregistrée" : "Aucune adresse"}
        </span>
      </div>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        Si vous n'avez pas votre téléphone au moment de vous connecter, un code peut être envoyé à
        cette adresse. Choisissez une adresse que vous consultez facilement.
      </p>
      {current && (
        <p className="mt-3 text-sm">
          Adresse actuelle : <span className="font-medium">{current}</span>
        </p>
      )}

      {step === "code" ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(confirm);
          }}
        >
          <p className="max-w-xl text-sm">
            Un code à 6 chiffres a été envoyé à <span className="font-medium">{email}</span>. Il est
            valable {LOGIN_CODE_MINUTES} minutes ; pensez à regarder dans les courriers
            indésirables.
          </p>
          <label htmlFor="backup-code" className="block text-sm font-medium">
            Code reçu par e-mail
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="backup-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-36 font-mono"
            />
            <Button type="submit" disabled={busy || code.replace(/\s+/g, "").length !== 6}>
              {busy ? "Vérification…" : "Confirmer"}
            </Button>
          </div>
          <button
            type="button"
            onClick={() => {
              setStep("idle");
              setError(null);
            }}
            className="text-sm font-medium text-primary hover:underline"
          >
            Changer d'adresse ou recevoir un nouveau code
          </button>
        </form>
      ) : (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(sendCode);
          }}
        >
          <div className="space-y-2">
            <label htmlFor="backup-email" className="block text-sm font-medium">
              {current ? "Nouvelle adresse e-mail de secours" : "Adresse e-mail de secours"}
            </label>
            <Input
              id="backup-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="max-w-sm"
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="backup-password" className="block text-sm font-medium">
              Mot de passe actuel (pour confirmer)
            </label>
            <Input
              id="backup-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="max-w-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !email.trim() || !password}>
              {busy ? "Envoi…" : "Envoyer un code de confirmation"}
            </Button>
            {current && (
              <Button
                type="button"
                variant="outline"
                disabled={busy || !password}
                onClick={() => void run(remove)}
              >
                Retirer l'adresse
              </Button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
