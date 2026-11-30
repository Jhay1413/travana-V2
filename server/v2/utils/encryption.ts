import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync } from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const SALT = "email_account_salt"; // static salt — key material comes from env secret

function getKey(): Buffer {
  const secret = process.env.EMAIL_ENCRYPTION_KEY;
  if (!secret) throw new Error("EMAIL_ENCRYPTION_KEY environment variable is not set");
  return scryptSync(secret, SALT, 32);
}

export function encrypt(plaintext: string): string {
  const key = getKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  // Format: iv(hex):tag(hex):ciphertext(hex)
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decrypt(ciphertext: string): string {
  const [ivHex, tagHex, dataHex] = ciphertext.split(":");
  if (!ivHex || !tagHex || !dataHex) throw new Error("Invalid encrypted payload format");

  const key = getKey();
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const data = Buffer.from(dataHex, "hex");

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

// Domain-separated subkey for keyed hashing (HMAC) of identifiers that must not be
// stored raw. Derived from the same server secret as encrypt/decrypt but never equal
// to it, so a leaked hash key cannot decrypt anything. Throws when the secret is unset.
let subkeyCache: { secret: string; byPurpose: Map<string, Buffer> } | null = null;

export function deriveSubkey(purpose: string): Buffer {
  const secret = process.env.EMAIL_ENCRYPTION_KEY;
  if (!secret) throw new Error("EMAIL_ENCRYPTION_KEY environment variable is not set");
  // getKey() runs scryptSync, so derive once per purpose and secret. The cache is module-private
  // and never logged or exported; callers get a copy.
  if (!subkeyCache || subkeyCache.secret !== secret) subkeyCache = { secret, byPurpose: new Map() };
  let subkey = subkeyCache.byPurpose.get(purpose);
  if (!subkey) {
    subkey = createHmac("sha256", getKey()).update(purpose).digest();
    subkeyCache.byPurpose.set(purpose, subkey);
  }
  return Buffer.from(subkey);
}
