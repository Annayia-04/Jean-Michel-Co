import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// Chiffrement des secrets enregistrés dans les Paramètres (clé OpenAI, mot de passe Gmail).
// AES-256-GCM avec une clé dérivée de BETTER_AUTH_SECRET : sans ce secret, la base seule ne
// permet pas de les lire. Changer BETTER_AUTH_SECRET oblige donc à ressaisir ces secrets.

const VERSION = "v1";

function key() {
  const secret = process.env["BETTER_AUTH_SECRET"];
  if (!secret || secret.length < 16) {
    throw new Error("BETTER_AUTH_SECRET manquant : impossible de chiffrer les secrets.");
  }
  // « tamis-parametres » est un sel de dérivation hérité des premières versions : ne pas le renommer,
  // sinon la clé OpenAI enregistrée et la table de correspondance deviendraient illisibles.
  return Buffer.from(hkdfSync("sha256", secret, "tamis-parametres", "secrets-v1", 32));
}

export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, data]).toString("base64")}`;
}

export function decryptSecret(sealed: string) {
  const [version, payload] = sealed.split(":");
  if (version !== VERSION || !payload) throw new Error("Secret illisible.");
  const raw = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
