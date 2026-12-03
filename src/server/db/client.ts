import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { seedDemo } from "./seed";
import { verifierEnvironnement } from "../garde-environnement";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

// Migrations générées par drizzle-kit, embarquées dans le bundle serveur.
const migrationFiles = import.meta.glob<string>("/drizzle/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

async function connect(): Promise<Db> {
  // Second filet : jamais de base distante dans l'application de bureau.
  verifierEnvironnement();
  const url = process.env["DATABASE_URL"];
  if (url) {
    // Serveur de développement : PostgreSQL désigné par DATABASE_URL (refusé sur le poste).
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    return drizzle(new Pool({ connectionString: url }), { schema }) as unknown as Db;
  }
  // Développement : PostgreSQL embarqué, stocké hors du projet (voir data-dir.ts).
  const { join } = await import("node:path");
  const { dataDir, migrateLegacyDatabase } = await import("../data-dir");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const path = join(dataDir(), "pglite");
  migrateLegacyDatabase(path);
  return drizzle(new PGlite(path), { schema }) as unknown as Db;
}

async function migrate(db: Db) {
  await db.execute(
    sql`create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now())`,
  );
  // node-postgres et PGlite renvoient tous deux les lignes dans `rows`.
  const applied = (await db.execute(sql`select name from app_migrations`)) as unknown as {
    rows: { name: string }[];
  };
  const done = new Set(applied.rows.map((r) => r.name));

  const files = Object.entries(migrationFiles)
    .map(([path, content]) => ({ name: path.split("/").pop()!, content }))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const file of files) {
    if (done.has(file.name)) continue;
    await db.transaction(async (tx) => {
      for (const statement of file.content.split("--> statement-breakpoint")) {
        if (statement.trim()) await tx.execute(sql.raw(statement));
      }
      await tx.execute(sql`insert into app_migrations (name) values (${file.name})`);
    });
  }

  // Campagnes d'exemple en développement uniquement : la base de production démarre vide.
  if (!done.has("seed:demo") && !process.env["DATABASE_URL"]) {
    await db.transaction(async (tx) => {
      await seedDemo(tx as unknown as Db);
      await tx.execute(sql`insert into app_migrations (name) values ('seed:demo')`);
    });
  }
}

const globalForDb = globalThis as unknown as {
  __oreegamiDb?: Promise<Db> | undefined;
  __oreegamiMigrating?: Promise<void> | undefined;
  __oreegamiMigrated?: number | undefined;
};

// Une seule connexion par processus (évite d'ouvrir deux fois PGlite lors du rechargement à chaud).
// Les migrations sont (re)vérifiées dès que le nombre de fichiers change, y compris à chaud en développement.
export async function getDb(): Promise<Db> {
  globalForDb.__oreegamiDb ??= connect().catch((error) => {
    globalForDb.__oreegamiDb = undefined;
    throw error;
  });
  const db = await globalForDb.__oreegamiDb;

  const count = Object.keys(migrationFiles).length;
  if (globalForDb.__oreegamiMigrated !== count) {
    globalForDb.__oreegamiMigrating ??= migrate(db)
      .then(() => {
        globalForDb.__oreegamiMigrated = count;
      })
      .finally(() => {
        globalForDb.__oreegamiMigrating = undefined;
      });
    await globalForDb.__oreegamiMigrating;
  }
  return db;
}
