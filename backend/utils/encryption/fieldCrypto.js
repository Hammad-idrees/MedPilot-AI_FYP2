const crypto = require("crypto");
const { getKeyProvider } = require("./keyProvider");

// Stored form: enc:<keyId>:<iv>:<tag>:<ciphertext>   (iv, tag and ciphertext are base64url)
// AES-256-GCM with a fresh 12-byte IV per value. The column name is bound in as additional
// authenticated data, so a ciphertext copied into a different column fails to decrypt.
const PREFIX = "enc:";
const IV_BYTES = 12;

const isEncrypted = (value) => typeof value === "string" && value.startsWith(PREFIX);

function encryptString(plain, context) {
  if (plain === null || plain === undefined) return plain;
  // Always encrypts, even text that happens to start with "enc:": user input must never be mistaken for
  // ciphertext and stored as plaintext. Code that may see stored values (the migration script) checks first.
  const provider = getKeyProvider();
  const keyId = provider.currentKeyId();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", provider.getKey(keyId), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX + keyId, iv, tag, body].map((part, i) => (i === 0 ? part : part.toString("base64url"))).join(":");
}

/**
 * Decrypt a stored value. Values without the prefix are returned as they are: rows written before
 * encryption was switched on stay readable until scripts/encryptExistingData.js has converted them.
 * A value that has the prefix but fails authentication throws; it is never returned as garbage.
 */
function decryptString(stored, context) {
  if (!isEncrypted(stored)) return stored;
  const parts = stored.split(":");
  if (parts.length !== 5) throw new Error(`Malformed ciphertext in ${context}`);
  const [, keyId, iv, tag, body] = parts;
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getKeyProvider().getKey(keyId),
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch (error) {
    if (/No encryption key/.test(error.message)) throw error;
    throw new Error(`Could not decrypt ${context}: data is corrupt or the key is wrong`);
  }
}

/** Key id a stored value was encrypted with, or null for plaintext. */
const keyIdOf = (stored) => (isEncrypted(stored) ? stored.split(":")[1] : null);

// Deterministic, keyed hash so an encrypted column can still be looked up for equality or made unique.
// The label separates indexes, so the same digits in a phone and a CNIC do not collide.
function blindIndex(label, normalizedValue) {
  return crypto
    .createHmac("sha256", getKeyProvider().blindIndexKey())
    .update(`${label}:${normalizedValue}`)
    .digest("hex");
}

module.exports = { encryptString, decryptString, isEncrypted, keyIdOf, blindIndex };
