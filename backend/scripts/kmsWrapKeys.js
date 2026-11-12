#!/usr/bin/env node
/**
 * Creates or wraps the encryption keys for KEY_PROVIDER=aws-kms and prints the lines to put in the environment.
 *
 *   node scripts/kmsWrapKeys.js --key-id alias/medpilot --generate [--ids v1,v2]
 *       Makes new keys inside KMS. Only ciphertext is printed; the plaintext is never shown or stored.
 *       Use this for a new installation.
 *
 *   node scripts/kmsWrapKeys.js --key-id alias/medpilot --wrap-env
 *       Wraps the keys currently in DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY, byte for byte. Use this to move an installation
 *       that already has encrypted data to KMS: the data is not touched and nothing has to be re-encrypted.
 *       Afterwards remove the two plaintext variables.
 *
 * AWS credentials and region come from the usual places (environment, profile, instance role). The key id can be the key id,
 * its ARN or an alias. The role the server runs as needs only kms:Decrypt on that key; this script needs kms:GenerateDataKey
 * and/or kms:Encrypt.
 */
require("../utils/loadEnv").loadEnv();
const { createEnvKeyProvider } = require("../utils/encryption/keyProvider");
const { KMSClient } = require("@aws-sdk/client-kms");
const { generateWrappedKey, wrapExistingKey, dataKeyPurpose, BLIND_PURPOSE } = require("../utils/encryption/kmsKeyProvider");

const argValue = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

async function main() {
  const keyId = argValue("--key-id") || process.env.KMS_KEY_ID;
  const generate = process.argv.includes("--generate");
  const wrapEnv = process.argv.includes("--wrap-env");
  if (!keyId || generate === wrapEnv) {
    console.error("Usage: node scripts/kmsWrapKeys.js --key-id <KMS key id, ARN or alias> (--generate [--ids v1,v2] | --wrap-env)");
    process.exit(2);
  }

  const client = new KMSClient({ ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}) });
  const wrapped = [];
  let blind;

  if (generate) {
    const ids = (argValue("--ids") || "v1").split(",").map((id) => id.trim());
    if (ids.some((id) => !/^[A-Za-z0-9_-]{1,16}$/.test(id))) throw new Error("--ids must be short names such as v1,v2");
    for (const id of ids) wrapped.push([id, await generateWrappedKey(client, keyId, dataKeyPurpose(id))]);
    blind = await generateWrappedKey(client, keyId, BLIND_PURPOSE);
  } else {
    const env = createEnvKeyProvider();
    const ids = (process.env.DATA_ENCRYPTION_KEYS || "").split(",").map((entry) => entry.trim().split(":")[0]);
    for (const id of ids) wrapped.push([id, await wrapExistingKey(client, keyId, env.getKey(id), dataKeyPurpose(id))]);
    blind = await wrapExistingKey(client, keyId, env.blindIndexKey(), BLIND_PURPOSE);
  }

  console.log("# Put these in the server's environment. Remove DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY.");
  console.log("KEY_PROVIDER=aws-kms");
  console.log(`KMS_KEY_ID=${keyId}`);
  console.log(`DATA_ENCRYPTION_KEYS_WRAPPED=${wrapped.map(([id, blob]) => `${id}:${blob}`).join(",")}`);
  console.log(`BLIND_INDEX_KEY_WRAPPED=${blind}`);
  if (generate) console.log("# Keep the KMS key and these blobs backed up separately from the database: without them the data cannot be read.");
}

main().catch((error) => {
  console.error(`Failed: ${error.message}`);
  process.exit(1);
});
