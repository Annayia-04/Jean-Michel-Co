import { createServerFn } from "@tanstack/react-start";
import { runDemoReset } from "@/server/demo";
import { requireAdmin } from "./auth";

// Réinitialise les données de démonstration (jamais disponible sur une base de production).
export const resetDemo = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .handler(({ context }) => runDemoReset(context.user.id));
