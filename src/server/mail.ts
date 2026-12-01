import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { dataDir } from "./data-dir";
import { getGmailCredentials } from "./settings";

// Envoi des e-mails de l'application (codes de double authentification) par le SMTP de Gmail,
// avec l'adresse et le mot de passe d'application des Paramètres (boîte Gmail).
// Sur la base de développement (sans DATABASE_URL), un message adressé à un domaine réservé
// aux tests (.test, .localhost, example.com…) ou envoyé sans boîte Gmail configurée n'est
// jamais envoyé : il est écrit dans mail-outbox.log, dans le dossier des données (data-dir.ts).

export type MailMessage = { to: string; subject: string; text: string };

const TEST_DOMAIN = /@(?:[^@]+\.)?(?:test|localhost|invalid|example|example\.(?:com|net|org))$/i;

function friendlyError(error: unknown) {
  const e = error as { code?: string; responseCode?: number };
  if (e.code === "EAUTH" || e.responseCode === 535) {
    return "Envoi refusé par Gmail : vérifiez l'adresse et le mot de passe d'application dans les Paramètres.";
  }
  if (e.code === "EENVELOPE") return "Adresse e-mail refusée par Gmail : vérifiez-la.";
  return "L'e-mail n'a pas pu être envoyé : réessayez dans quelques minutes.";
}

async function writeOutbox(message: MailMessage) {
  const entry = [
    `--- ${new Date().toISOString()}`,
    `À : ${message.to}`,
    `Objet : ${message.subject}`,
    "",
    message.text,
    "",
    "",
  ].join("\n");
  await appendFile(join(dataDir(), "mail-outbox.log"), entry, "utf8");
}

export async function sendMail(message: MailMessage) {
  const creds = await getGmailCredentials();
  if (!process.env["DATABASE_URL"] && (!creds || TEST_DOMAIN.test(message.to))) {
    await writeOutbox(message);
    return;
  }
  if (!creds) {
    throw new Error(
      "L'envoi d'e-mails n'est pas configuré : l'administrateur doit renseigner la boîte Gmail dans les Paramètres.",
    );
  }
  const { createTransport } = await import("nodemailer");
  const transport = createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: creds.address, pass: creds.password },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.sendMail({
      from: { name: "Hackathon Oreegami", address: creds.address },
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  } catch (error) {
    throw new Error(friendlyError(error));
  } finally {
    transport.close();
  }
}
