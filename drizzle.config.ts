import { defineConfig } from "drizzle-kit";

// `npm run db:generate` crée une migration SQL dans drizzle/ à partir du schéma.
// Les migrations sont appliquées automatiquement au démarrage (src/server/db/client.ts).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
});
