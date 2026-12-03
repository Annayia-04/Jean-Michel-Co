import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  type ErrorComponentProps,
  useRouter,
  HeadContent,
  Scripts,
  redirect,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { appliquerThemeNuit } from "@/lib/theme-nuit";

import appCss from "../styles.css?url";
import jmCss from "../jm.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "../components/ui/sonner";
import { getAppContext } from "../functions/auth";

// Seule page accessible sans être connecté.
const PUBLIC_PATHS = ["/connexion"];

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-7xl font-semibold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page introuvable</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Cette page n'existe pas, ou l'élément demandé a été supprimé (par exemple un CV arrivé au
          terme de sa durée de conservation).
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Retour à l'accueil
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Cette page n'a pas pu s'afficher
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Un problème est survenu. Réessayez, ou revenez à l'accueil.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Réessayer
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Retour à l'accueil
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ location }) => {
    const { user, orgName, require2fa, retentionMonths, iaLocale } = await getAppContext();
    if (!user && !PUBLIC_PATHS.includes(location.pathname)) {
      throw redirect({ to: "/connexion", search: { redirect: location.href } });
    }
    // Double authentification obligatoire : tant qu'elle n'est pas activée, seul « Mon compte » est accessible.
    if (user && require2fa && !user.twoFactorEnabled && location.pathname !== "/mon-compte") {
      throw redirect({ to: "/mon-compte" });
    }
    return { user, orgName, require2fa, retentionMonths, iaLocale };
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      // Même titre d'onglet sur toutes les pages (demande du client).
      { title: "Hackathon Oreegami" },
      {
        name: "description",
        content:
          "Jean-Michel : vos documents pseudonymisés sur le poste, relus par vous, avant toute lecture par une IA.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "stylesheet",
        href: jmCss,
      },
      // ENF-06 : aucune police chargée depuis le réseau. Les familles de la maquette sont servies
      // depuis public/fonts (JM Sans, JM Serif) et la monospace est celle du système, comme dans la
      // maquette. La feuille distante qui tirait Instrument Sans / Newsreader / JetBrains Mono est
      // retirée : JetBrains Mono décalait de 2 px la largeur de tous les libellés techniques.
      { rel: "icon", href: "/favicon-32.png", type: "image/png", sizes: "32x32" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // La nuit tombe à 18 h, comme dans la maquette : l'attribut est posé côté client.
  useEffect(() => appliquerThemeNuit(), []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="bottom-right" />
    </QueryClientProvider>
  );
}
