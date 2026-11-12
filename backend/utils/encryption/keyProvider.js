// Where encryption keys come from. The rest of the code only talks to the provider interface:
//
//   currentKeyId()        -> id stamped on everything encrypted from now on
//   getKey(keyId)         -> 32-byte Buffer for that id (throws if unknown)
//   blindIndexKey()       -> 32-byte Buffer used for searchable hashes; must never change, or every
//                            stored hash stops matching
//
// The environment provider reads the keys from environment variables. With KEY_PROVIDER=aws-kms the keys are held as
// KMS-wrapped ciphertext instead and unwrapped once at start-up (kmsKeyProvider.js); nothing else in the code changes.
// Call `await initKeyProvider()` once before the first encrypted read or write (server.js and the scripts do).

const KEY_BYTES = 32;
const TEST_KEY = Buffer.alloc(KEY_BYTES, 7);
const TEST_BLIND_KEY = Buffer.alloc(KEY_BYTES, 9);

const decodeKey = (b64, name) => {
  const key = Buffer.from(String(b64 || "").trim(), "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(`${name} must be ${KEY_BYTES} random bytes encoded as base64`);
  }
  return key;
};

function createEnvKeyProvider(env = process.env) {
  const isTest = env.NODE_ENV === "test";
  const keys = new Map();

  if (env.DATA_ENCRYPTION_KEYS) {
    for (const entry of env.DATA_ENCRYPTION_KEYS.split(",")) {
      const [id, b64, ...rest] = entry.trim().split(":");
      if (!id || !b64 || rest.length || !/^[A-Za-z0-9_-]{1,16}$/.test(id)) {
        throw new Error('DATA_ENCRYPTION_KEYS must look like "v1:<base64>[,v2:<base64>]"');
      }
      if (keys.has(id)) throw new Error(`DATA_ENCRYPTION_KEYS lists "${id}" twice`);
      keys.set(id, decodeKey(b64, `DATA_ENCRYPTION_KEYS (${id})`));
    }
  } else if (isTest) {
    keys.set("t1", TEST_KEY);
  }
  if (keys.size === 0) {
    throw new Error(
      "DATA_ENCRYPTION_KEYS is not set. Generate one with: " +
        "node -e \"console.log('v1:'+require('crypto').randomBytes(32).toString('base64'))\"",
    );
  }

  const ids = [...keys.keys()];
  const currentId = env.DATA_ENCRYPTION_KEY_ID || ids[ids.length - 1];
  if (!keys.has(currentId)) throw new Error(`DATA_ENCRYPTION_KEY_ID "${currentId}" is not in DATA_ENCRYPTION_KEYS`);

  let blindKey;
  if (env.BLIND_INDEX_KEY) blindKey = decodeKey(env.BLIND_INDEX_KEY, "BLIND_INDEX_KEY");
  else if (isTest) blindKey = TEST_BLIND_KEY;
  else throw new Error("BLIND_INDEX_KEY is not set (32 random bytes, base64). Keep it stable: it is never rotated.");

  return {
    source: "env",
    currentKeyId: () => currentId,
    getKey: (keyId) => {
      const key = keys.get(keyId);
      if (!key) throw new Error(`No encryption key with id "${keyId}" is configured`);
      return key;
    },
    blindIndexKey: () => blindKey,
  };
}

let provider = null;

function getKeyProvider() {
  if (!provider) {
    // With KMS selected the keys only exist after initKeyProvider() has unwrapped them. Falling back to the environment
    // provider here would silently use other keys (in a test run, the built-in test key), so it is an error instead.
    if (process.env.KEY_PROVIDER === "aws-kms") {
      throw new Error("The encryption key provider is not initialised: await initKeyProvider() before the first encrypted read or write");
    }
    provider = createEnvKeyProvider();
  }
  return provider;
}

/**
 * Chooses the provider from KEY_PROVIDER ("env", the default, or "aws-kms") and loads its keys. For KMS this is the
 * only place the network is used; it rejects (and the server does not start) when KMS cannot supply the keys.
 */
async function initKeyProvider(env = process.env) {
  const kind = env.KEY_PROVIDER || "env";
  if (kind === "aws-kms") {
    const { createKmsKeyProvider } = require("./kmsKeyProvider");
    provider = await createKmsKeyProvider({ env });
  } else if (kind === "env") {
    provider = createEnvKeyProvider(env);
  } else {
    throw new Error(`KEY_PROVIDER must be "env" or "aws-kms", not "${kind}"`);
  }
  return provider;
}

/** Swap the provider (tests, or a KMS-backed implementation). Pass null to reload from the environment. */
function setKeyProvider(next) {
  provider = next;
}

module.exports = { createEnvKeyProvider, getKeyProvider, setKeyProvider, initKeyProvider };
