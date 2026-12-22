import { decrypt, encrypt } from "../../utils/encryption";
import { IsellReaderError } from "./isell-reader.errors";

// Everything the reader keeps secret (username, password, session cookies) is stored as "v1:" + the existing AES-256-GCM
// payload of utils/encryption. The prefix leaves room to move to another key or scheme later without guessing the format.
const PREFIX = "v1:";

export function sealSecret(plain: string): string {
  return PREFIX + encrypt(plain);
}

/** Any failure to decrypt (wrong key, damaged data, another format) is a typed error: the owner must enter the login again. */
export function openSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) throw new IsellReaderError("credentials_unreadable");
  try {
    return decrypt(stored.slice(PREFIX.length));
  } catch {
    throw new IsellReaderError("credentials_unreadable");
  }
}
