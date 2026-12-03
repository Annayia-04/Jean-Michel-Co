// Réinitialise le mot de passe d'un compte de la base locale (mot de passe oublié, aucune session
// ouverte). Le nouveau mot de passe est saisi au clavier, sans être affiché ni enregistré ailleurs.
// Le serveur doit être arrêté : la base embarquée ne s'ouvre que dans un seul programme à la fois.
// Usage : npm.cmd run reinitialiser-mot-de-passe -- adresse@exemple.fr

import { connect } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { hashPassword } from "better-auth/crypto";
import { PGlite } from "@electric-sql/pglite";
import { dataDir } from "../src/server/data-dir";

const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!email.includes("@")) {
  console.error(
    "Indiquez l'adresse e-mail du compte : npm.cmd run reinitialiser-mot-de-passe -- adresse@exemple.fr",
  );
  process.exit(1);
}

const serverRunning = await new Promise<boolean>((resolve) => {
  const s = connect(8080, "127.0.0.1");
  s.once("connect", () => (s.destroy(), resolve(true)));
  s.once("error", () => resolve(false));
});
if (serverRunning) {
  console.error(
    "Le serveur tourne encore sur le port 8080 : arrêtez-le (Ctrl+C dans son terminal), puis relancez cette commande.",
  );
  process.exit(1);
}

// Saisie masquée : rien ne s'affiche pendant la frappe.
function ask(question: string) {
  return new Promise<string>((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const output = rl as unknown as {
      _writeToOutput: (s: string) => void;
      output: NodeJS.WriteStream;
    };
    let asked = false;
    output._writeToOutput = (s: string) => {
      if (!asked) {
        output.output.write(s);
        asked = true;
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

const db = new PGlite(join(dataDir(), "pglite"));
try {
  const found = await db.query<{ id: string }>(`select id from "user" where lower(email) = $1`, [
    email,
  ]);
  const userId = found.rows[0]?.id;
  if (!userId) {
    const count = await db.query<{ n: number }>(`select count(*)::int as n from "user"`);
    console.error(
      `Aucun compte avec l'adresse ${email} (la base contient ${count.rows[0]?.n ?? 0} compte(s)).`,
    );
    process.exit(1);
  }
  // Trois essais : une saisie vide ou trop courte redemande au lieu d'arrêter la commande.
  let first = "";
  for (let attempt = 1; attempt <= 3 && !first; attempt++) {
    const typed = await ask("Nouveau mot de passe (10 caractères minimum, rien ne s'affiche) : ");
    if (typed.length >= 10) {
      const second = await ask("Confirmez le mot de passe : ");
      if (typed === second) first = typed;
      else console.error("Les deux saisies ne correspondent pas, recommencez.");
    } else {
      console.error(
        typed ? "Trop court : 10 caractères minimum, recommencez." : "Saisie vide, recommencez.",
      );
    }
  }
  if (!first) {
    console.error("Trois essais sans succès. Rien n'a été modifié.");
    process.exit(1);
  }
  const updated = await db.query(
    `update account set password = $1, updated_at = now() where user_id = $2 and provider_id = 'credential'`,
    [await hashPassword(first), userId],
  );
  if (!updated.affectedRows) {
    console.error("Ce compte n'a pas de mot de passe enregistré. Rien n'a été modifié.");
    process.exit(1);
  }
  // Par sécurité, les sessions ouvertes de ce compte sont fermées.
  await db.query(`delete from session where user_id = $1`, [userId]);
  console.log(
    `Mot de passe mis à jour pour ${email}. Relancez le serveur (npm.cmd run dev) et connectez-vous.`,
  );
} finally {
  await db.close();
}
