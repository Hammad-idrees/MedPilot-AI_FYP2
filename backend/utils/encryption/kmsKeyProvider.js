// Encryption keys protected by AWS KMS (project report, Module 8 FR6 / NFR5 and UC-18).
//
// Envelope encryption: the 32-byte data keys that encrypt patient fields are never stored in the clear. Each one lives
// in the environment (or a secret store) as a ciphertext that only a KMS key can open. At start-up this module asks KMS
// to decrypt them once and keeps the plaintext in memory, so every later read and write needs no network call and the
// provider still answers the same three synchronous methods as the environment provider.
//
//   DATA_ENCRYPTION_KEYS_WRAPPED = v1:<base64 ciphertext>[,v2:<base64 ciphertext>]
//   BLIND_INDEX_KEY_WRAPPED      = <base64 ciphertext>
//   KMS_KEY_ID                   = the KMS key (id, ARN or alias) that must open them; pinning it means a blob wrapped under any
//                                  other key is refused
//
// Each ciphertext is bound to what it is for (an "encryption context" of app and purpose), so a blob wrapped as the blind-index
// key cannot be passed off as a data key, and the other way round. If KMS cannot be reached or refuses, the server does not start:
// running without keys would mean writing data that can never be read back (report UC-18, alternate flow A2). Once started it keeps
// working from memory; revoking the KMS key therefore takes effect at the next restart.
const KEY_BYTES = 32;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;
const APP_CONTEXT = "medpilot";
const ATTEMPTS = 3;
const BACKOFF_MS = 400;

// KMS_DEPLOYMENT (for example "prod" or "staging") is added to the context when set, so blobs wrapped for one deployment
// do not open in another even if both use the same KMS key. It must be the same when wrapping and when starting.
const contextFor = (purpose, deployment) => ({ app: APP_CONTEXT, purpose, ...(deployment ? { deployment } : {}) });
const dataKeyPurpose = (id) => `data-key:${id}`;
const BLIND_PURPOSE = "blind-index";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The AWS SDK is only loaded when KMS is actually used, so deployments on the environment provider do not need it.
function defaultClient(env) {
  const { KMSClient } = require("@aws-sdk/client-kms");
  return new KMSClient({ ...(env.AWS_REGION ? { region: env.AWS_REGION } : {}) });
}

function commands() {
  return require("@aws-sdk/client-kms");
}

function describeFailure(error) {
  const name = error?.name || "Error";
  if (name === "AccessDeniedException") return "KMS refused access (check the IAM permissions for kms:Decrypt on this key)";
  if (name === "IncorrectKeyException" || name === "InvalidCiphertextException") {
    return "KMS could not open the key blob (wrong KMS key, wrong encryption context, or the blob is damaged)";
  }
  if (name === "DisabledException" || name === "KMSInvalidStateException") return "the KMS key is disabled or being deleted";
  if (name === "NotFoundException") return "the KMS key was not found";
  if (name === "CredentialsProviderError") return "no AWS credentials are available";
  if (["UnrecognizedClientException", "ExpiredTokenException", "InvalidSignatureException"].includes(name)) return "AWS did not accept the credentials (wrong, expired or revoked)";
  return "KMS could not be reached";
}

// Failures that retrying cannot fix. Anything else (timeouts, throttling, connection errors) is retried briefly.
const PERMANENT = [
  "AccessDeniedException",
  "IncorrectKeyException",
  "InvalidCiphertextException",
  "DisabledException",
  "KMSInvalidStateException",
  "NotFoundException",
  "InvalidKeyUsageException",
  "UnrecognizedClientException",
  "ExpiredTokenException",
  "InvalidSignatureException",
  "InvalidGrantTokenException",
];
const isPermanent = (error) => PERMANENT.includes(error?.name);

async function decryptBlob(client, blobBase64, purpose, keyId, label, { sleepFn = sleep, deployment } = {}) {
  const blob = Buffer.from(String(blobBase64 || "").trim(), "base64");
  if (blob.length === 0) throw new Error(`${label} is empty or not base64`);
  const { DecryptCommand } = commands();

  let lastError;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const result = await client.send(
        new DecryptCommand({ CiphertextBlob: blob, EncryptionContext: contextFor(purpose, deployment), ...(keyId ? { KeyId: keyId } : {}) }),
      );
      const key = Buffer.from(result.Plaintext || []);
      if (key.length !== KEY_BYTES) throw Object.assign(new Error("wrong length"), { name: "WrongKeyLength" });
      return key;
    } catch (error) {
      lastError = error;
      if (error.name === "WrongKeyLength") throw new Error(`${label}: KMS returned a key of the wrong length (expected ${KEY_BYTES} bytes)`);
      if (isPermanent(error)) break;
      if (attempt < ATTEMPTS) await sleepFn(BACKOFF_MS * 2 ** (attempt - 1));
    }
  }
  throw new Error(`Cannot unwrap ${label}: ${describeFailure(lastError)}. The server will not start without its encryption keys.`);
}

function parseWrapped(value) {
  const entries = [];
  for (const entry of String(value || "").split(",")) {
    const [id, blob, ...rest] = entry.trim().split(":");
    if (!id || !blob || rest.length || !ID_PATTERN.test(id)) {
      throw new Error('DATA_ENCRYPTION_KEYS_WRAPPED must look like "v1:<base64>[,v2:<base64>]"');
    }
    if (entries.some(([seen]) => seen === id)) throw new Error(`DATA_ENCRYPTION_KEYS_WRAPPED lists "${id}" twice`);
    entries.push([id, blob]);
  }
  return entries;
}

/** Problems with the KMS settings that can be found without calling KMS. */
function findKmsConfigProblems(env = process.env) {
  const problems = [];
  if (!env.DATA_ENCRYPTION_KEYS_WRAPPED) problems.push("DATA_ENCRYPTION_KEYS_WRAPPED is not set (KEY_PROVIDER=aws-kms; create it with scripts/kmsWrapKeys.js)");
  else {
    try {
      parseWrapped(env.DATA_ENCRYPTION_KEYS_WRAPPED);
    } catch (error) {
      problems.push(error.message);
    }
  }
  if (!env.BLIND_INDEX_KEY_WRAPPED) problems.push("BLIND_INDEX_KEY_WRAPPED is not set (KEY_PROVIDER=aws-kms)");
  if (env.NODE_ENV === "production" && !env.KMS_KEY_ID) problems.push("KMS_KEY_ID must be set in production so only keys wrapped under your KMS key are accepted");
  if (env.DATA_ENCRYPTION_KEYS || env.BLIND_INDEX_KEY) {
    problems.push("DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY must be removed when KEY_PROVIDER=aws-kms, or the plaintext keys defeat the point of KMS");
  }
  return problems;
}

/**
 * Unwraps every key with KMS and returns a provider with the same interface as the environment provider.
 * `client` and `sleepFn` can be replaced in tests.
 */
async function createKmsKeyProvider({ env = process.env, client, sleepFn } = {}) {
  const problems = findKmsConfigProblems(env);
  if (problems.length) throw new Error(problems.join("; "));

  const kms = client || defaultClient(env);
  const keyId = env.KMS_KEY_ID || undefined;
  const deployment = env.KMS_DEPLOYMENT || undefined;
  const keys = new Map();
  for (const [id, blob] of parseWrapped(env.DATA_ENCRYPTION_KEYS_WRAPPED)) {
    keys.set(id, await decryptBlob(kms, blob, dataKeyPurpose(id), keyId, `data key "${id}"`, { sleepFn, deployment }));
  }
  const blindKey = await decryptBlob(kms, env.BLIND_INDEX_KEY_WRAPPED, BLIND_PURPOSE, keyId, "the blind-index key", { sleepFn, deployment });

  const ids = [...keys.keys()];
  const currentId = env.DATA_ENCRYPTION_KEY_ID || ids[ids.length - 1];
  if (!keys.has(currentId)) throw new Error(`DATA_ENCRYPTION_KEY_ID "${currentId}" is not in DATA_ENCRYPTION_KEYS_WRAPPED`);

  return {
    source: "aws-kms",
    currentKeyId: () => currentId,
    getKey: (id) => {
      const key = keys.get(id);
      if (!key) throw new Error(`No encryption key with id "${id}" is configured`);
      return key;
    },
    blindIndexKey: () => blindKey,
  };
}

// ── wrapping (used by scripts/kmsWrapKeys.js) ─────────────────────────────────────────────────────

/** Creates a fresh 32-byte key inside KMS and returns only its ciphertext: the plaintext never needs to be seen. */
async function generateWrappedKey(client, keyId, purpose, deployment = process.env.KMS_DEPLOYMENT) {
  const { GenerateDataKeyCommand } = commands();
  const result = await client.send(new GenerateDataKeyCommand({ KeyId: keyId, KeySpec: "AES_256", EncryptionContext: contextFor(purpose, deployment) }));
  result.Plaintext?.fill?.(0);
  return Buffer.from(result.CiphertextBlob).toString("base64");
}

/** Wraps a key that already exists (migrating from the environment provider without re-encrypting any data). */
async function wrapExistingKey(client, keyId, rawKey, purpose, deployment = process.env.KMS_DEPLOYMENT) {
  const { EncryptCommand } = commands();
  const result = await client.send(new EncryptCommand({ KeyId: keyId, Plaintext: rawKey, EncryptionContext: contextFor(purpose, deployment) }));
  return Buffer.from(result.CiphertextBlob).toString("base64");
}

module.exports = {
  createKmsKeyProvider,
  findKmsConfigProblems,
  generateWrappedKey,
  wrapExistingKey,
  dataKeyPurpose,
  BLIND_PURPOSE,
  contextFor,
};
