import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { LOGIN_CODE_MINUTES } from "../lib/user-schema";
import { getDb } from "./db/client";
import { user, verification } from "./db/schema";
import { sendMail } from "./mail";

// Adresse e-mail de secours : elle n'est enregistrée qu'une fois saisi le code envoyé à cette
// adresse, ce qui écarte les fautes de frappe. Le code est haché et valable 10 minutes.

const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 30;

type Pending = { email: string; hash: string; attempts: number };

const identifier = (userId: string) => `backup-email-${userId}`;

function hashCode(userId: string, code: string) {
  return createHmac("sha256", process.env["BETTER_AUTH_SECRET"] ?? "")
    .update(`${userId}:${code}`)
    .digest();
}

export async function startBackupEmailChange(userId: string, email: string) {
  const db = await getDb();
  const id = identifier(userId);
  const [previous] = await db
    .select({ createdAt: verification.createdAt })
    .from(verification)
    .where(eq(verification.identifier, id));
  if (previous && Date.now() - previous.createdAt.getTime() < RESEND_SECONDS * 1000) {
    throw new Error(
      "Un code vient d'être envoyé : patientez quelques secondes avant d'en redemander un.",
    );
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const pending: Pending = { email, hash: hashCode(userId, code).toString("hex"), attempts: 0 };
  await db.delete(verification).where(eq(verification.identifier, id));
  await db.insert(verification).values({
    id: crypto.randomUUID(),
    identifier: id,
    value: JSON.stringify(pending),
    expiresAt: new Date(Date.now() + LOGIN_CODE_MINUTES * 60_000),
  });
  try {
    await sendMail({
      to: email,
      subject: "Hackathon Oreegami : confirmez votre adresse e-mail de secours",
      text: [
        "Bonjour,",
        "",
        `Pour faire de cette adresse l'adresse e-mail de secours de votre compte Hackathon Oreegami, saisissez ce code dans « Mon compte » : ${code}`,
        "",
        `Il est valable ${LOGIN_CODE_MINUTES} minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.`,
      ].join("\n"),
    });
  } catch (error) {
    await db.delete(verification).where(eq(verification.identifier, id));
    throw error;
  }
}

// Renvoie l'adresse confirmée.
export async function confirmBackupEmailChange(userId: string, code: string) {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(verification)
    .where(eq(verification.identifier, identifier(userId)));
  if (!row || row.expiresAt.getTime() < Date.now()) {
    throw new Error("Code expiré : demandez-en un nouveau.");
  }
  const pending = JSON.parse(row.value) as Pending;
  if (pending.attempts >= MAX_ATTEMPTS) {
    await db.delete(verification).where(eq(verification.id, row.id));
    throw new Error("Trop d'essais : demandez un nouveau code.");
  }
  const expected = Buffer.from(pending.hash, "hex");
  const given = hashCode(userId, code);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await db
      .update(verification)
      .set({ value: JSON.stringify({ ...pending, attempts: pending.attempts + 1 }) })
      .where(eq(verification.id, row.id));
    throw new Error("Code incorrect.");
  }
  await db.transaction(async (tx) => {
    await tx
      .update(user)
      .set({ backupEmail: pending.email, updatedAt: new Date() })
      .where(eq(user.id, userId));
    await tx.delete(verification).where(eq(verification.id, row.id));
  });
  return pending.email;
}

export async function clearBackupEmail(userId: string) {
  const db = await getDb();
  await db
    .update(user)
    .set({ backupEmail: null, updatedAt: new Date() })
    .where(eq(user.id, userId));
}
