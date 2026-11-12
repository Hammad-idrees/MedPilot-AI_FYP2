const crypto = require("crypto");
const { createKmsKeyProvider, findKmsConfigProblems, generateWrappedKey, wrapExistingKey, dataKeyPurpose, BLIND_PURPOSE } = require("../utils/encryption/kmsKeyProvider");
const { createEnvKeyProvider, setKeyProvider, initKeyProvider } = require("../utils/encryption/keyProvider");
const { encryptString, decryptString, blindIndex } = require("../utils/encryption/fieldCrypto");
const { findConfigProblems } = require("../utils/startupChecks");

const noSleep = async () => {};
const awsError = (name) => Object.assign(new Error(`${name} from AWS`), { name });

// A stand-in for KMS that behaves like the real service where it matters here: a blob only opens under the key it was
// wrapped with and the exact encryption context it was wrapped with, and a pinned KeyId must match.
function fakeKms({ keyId = "alias/medpilot", failures = [] } = {}) {
  const calls = [];
  const queue = [...failures];
  const wrap = (plaintext, context) => Buffer.from(JSON.stringify({ keyId, context, plaintext: Buffer.from(plaintext).toString("base64") })).toString("base64");
  const client = {
    calls,
    wrap,
    async send(command) {
      calls.push({ type: command.constructor.name, input: command.input });
      if (queue.length) {
        const next = queue.shift();
        if (next) throw next;
      }
      const input = command.input;
      if (command.constructor.name === "DecryptCommand") {
        let record;
        try {
          record = JSON.parse(Buffer.from(input.CiphertextBlob).toString());
        } catch {
          throw awsError("InvalidCiphertextException");
        }
        if (input.KeyId && input.KeyId !== record.keyId) throw awsError("IncorrectKeyException");
        if (JSON.stringify(input.EncryptionContext) !== JSON.stringify(record.context)) throw awsError("InvalidCiphertextException");
        return { Plaintext: Buffer.from(record.plaintext, "base64"), KeyId: record.keyId };
      }
      if (command.constructor.name === "GenerateDataKeyCommand") {
        const plaintext = crypto.randomBytes(32);
        return { Plaintext: plaintext, CiphertextBlob: Buffer.from(wrap(plaintext, input.EncryptionContext), "base64") };
      }
      if (command.constructor.name === "EncryptCommand") return { CiphertextBlob: Buffer.from(wrap(input.Plaintext, input.EncryptionContext), "base64") };
      throw new Error(`unexpected ${command.constructor.name}`);
    },
  };
  return client;
}

const raw = { v1: crypto.randomBytes(32), v2: crypto.randomBytes(32), blind: crypto.randomBytes(32) };
const wrapped = (kms) => ({
  v1: kms.wrap(raw.v1, { app: "medpilot", purpose: "data-key:v1" }),
  v2: kms.wrap(raw.v2, { app: "medpilot", purpose: "data-key:v2" }),
  blind: kms.wrap(raw.blind, { app: "medpilot", purpose: "blind-index" }),
});
const envFor = (kms, over = {}) => {
  const w = wrapped(kms);
  return { KEY_PROVIDER: "aws-kms", KMS_KEY_ID: "alias/medpilot", DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${w.v1},v2:${w.v2}`, BLIND_INDEX_KEY_WRAPPED: w.blind, ...over };
};

afterEach(() => setKeyProvider(null));

describe("createKmsKeyProvider", () => {
  test("unwraps every key once and answers the same three methods as the environment provider", async () => {
    const kms = fakeKms();
    const provider = await createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: noSleep });
    expect(provider.source).toBe("aws-kms");
    expect(provider.getKey("v1").equals(raw.v1)).toBe(true);
    expect(provider.getKey("v2").equals(raw.v2)).toBe(true);
    expect(provider.blindIndexKey().equals(raw.blind)).toBe(true);
    expect(provider.currentKeyId()).toBe("v2"); // the last one, as with the environment provider
    expect(kms.calls).toHaveLength(3);
  });

  test("DATA_ENCRYPTION_KEY_ID picks the current key, and an unknown id is refused", async () => {
    const kms = fakeKms();
    const provider = await createKmsKeyProvider({ env: envFor(kms, { DATA_ENCRYPTION_KEY_ID: "v1" }), client: kms, sleepFn: noSleep });
    expect(provider.currentKeyId()).toBe("v1");
    await expect(createKmsKeyProvider({ env: envFor(kms, { DATA_ENCRYPTION_KEY_ID: "v9" }), client: kms, sleepFn: noSleep })).rejects.toThrow(/"v9" is not in/);
    expect(() => provider.getKey("nope")).toThrow(/No encryption key with id "nope"/);
  });

  test("keys are only ever fetched at start-up: using the provider afterwards makes no KMS call", async () => {
    const kms = fakeKms();
    const provider = await createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: noSleep });
    const before = kms.calls.length;
    for (let i = 0; i < 50; i += 1) provider.getKey("v1");
    expect(kms.calls.length).toBe(before);
  });

  test("each request carries the encryption context and pins the KMS key", async () => {
    const kms = fakeKms();
    await createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: noSleep });
    const byPurpose = Object.fromEntries(kms.calls.map((call) => [call.input.EncryptionContext.purpose, call.input]));
    expect(Object.keys(byPurpose).sort()).toEqual(["blind-index", "data-key:v1", "data-key:v2"]);
    for (const input of Object.values(byPurpose)) {
      expect(input.EncryptionContext.app).toBe("medpilot");
      expect(input.KeyId).toBe("alias/medpilot");
    }
  });

  test("keys from KMS encrypt and decrypt exactly like the same keys from the environment (so migration needs no re-encryption)", async () => {
    const kms = fakeKms();
    const kmsProvider = await createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: noSleep });
    const envProvider = createEnvKeyProvider({
      NODE_ENV: "production",
      DATA_ENCRYPTION_KEYS: `v1:${raw.v1.toString("base64")},v2:${raw.v2.toString("base64")}`,
      BLIND_INDEX_KEY: raw.blind.toString("base64"),
    });

    setKeyProvider(envProvider);
    const stored = encryptString("Muhammad Ali Khan", "Patient.fullName");
    const hashFromEnv = blindIndex("35202-1111111-1");

    setKeyProvider(kmsProvider);
    expect(decryptString(stored, "Patient.fullName")).toBe("Muhammad Ali Khan");
    expect(blindIndex("35202-1111111-1")).toBe(hashFromEnv);
    const fresh = encryptString("Sara", "Patient.fullName");

    setKeyProvider(envProvider);
    expect(decryptString(fresh, "Patient.fullName")).toBe("Sara");
  });

  test("a blob wrapped for one purpose is refused for another, so keys cannot be swapped", async () => {
    const kms = fakeKms();
    const w = wrapped(kms);
    // the blind-index blob put where a data key belongs
    const env = envFor(kms, { DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${w.blind}` });
    await expect(createKmsKeyProvider({ env, client: kms, sleepFn: noSleep })).rejects.toThrow(/could not open the key blob/);
    // and v2's blob under the id v1
    await expect(createKmsKeyProvider({ env: envFor(kms, { DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${w.v2}` }), client: kms, sleepFn: noSleep })).rejects.toThrow(/could not open/);
    expect(kms.calls.filter((call) => call.type === "DecryptCommand").length).toBeLessThanOrEqual(2); // never retried: it cannot succeed
  });

  test("a blob wrapped under a different KMS key is refused when the key is pinned", async () => {
    const other = fakeKms({ keyId: "alias/someone-else" });
    const mine = fakeKms();
    const env = envFor(other); // blobs from the other key
    await expect(createKmsKeyProvider({ env, client: mine, sleepFn: noSleep })).rejects.toThrow(/could not open the key blob/);
    const w = wrapped(other);
    await expect(
      createKmsKeyProvider({ env: { ...env, DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${w.v1}`, BLIND_INDEX_KEY_WRAPPED: w.blind }, client: other, sleepFn: noSleep }),
    ).rejects.toThrow(/could not open/); // pinned to alias/medpilot, blobs are from alias/someone-else
  });

  test("an unreachable KMS is retried with a pause and then stops the start-up with a clear reason", async () => {
    const down = awsError("TimeoutError");
    const kms = fakeKms({ failures: [down, down, down] });
    const pauses = [];
    await expect(createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: async (ms) => pauses.push(ms) })).rejects.toThrow(
      /Cannot unwrap data key "v1": KMS could not be reached\. The server will not start/,
    );
    expect(kms.calls).toHaveLength(3);
    expect(pauses).toEqual([400, 800]);
  });

  test("a brief outage is survived", async () => {
    const kms = fakeKms({ failures: [awsError("TimeoutError"), null] });
    const provider = await createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: noSleep });
    expect(provider.getKey("v1").equals(raw.v1)).toBe(true);
  });

  test.each([
    ["AccessDeniedException", /refused access/],
    ["DisabledException", /disabled or being deleted/],
    ["NotFoundException", /not found/],
    ["CredentialsProviderError", /no AWS credentials/],
  ])("%s gives a specific message and (when permanent) is not retried", async (name, message) => {
    const kms = fakeKms({ failures: [awsError(name), awsError(name), awsError(name)] });
    await expect(createKmsKeyProvider({ env: envFor(kms), client: kms, sleepFn: noSleep })).rejects.toThrow(message);
    if (name !== "CredentialsProviderError") expect(kms.calls).toHaveLength(1);
  });

  test("a key of the wrong length from KMS is refused", async () => {
    const kms = fakeKms();
    const short = kms.wrap(Buffer.alloc(16, 1), { app: "medpilot", purpose: "data-key:v1" });
    await expect(
      createKmsKeyProvider({ env: envFor(kms, { DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${short}` }), client: kms, sleepFn: noSleep }),
    ).rejects.toThrow(/wrong length/);
  });

  test("error messages never contain the key material or the blobs", async () => {
    const kms = fakeKms({ failures: [awsError("AccessDeniedException")] });
    const env = envFor(kms);
    let message = "";
    try {
      await createKmsKeyProvider({ env, client: kms, sleepFn: noSleep });
    } catch (error) {
      message = error.message;
    }
    expect(message).not.toContain(raw.v1.toString("base64"));
    expect(message).not.toContain(wrapped(kms).v1);
    expect(message).not.toContain(env.BLIND_INDEX_KEY_WRAPPED);
  });
});

describe("findKmsConfigProblems", () => {
  const kms = fakeKms();
  const good = () => envFor(kms);

  test("accepts a complete configuration", () => {
    expect(findKmsConfigProblems(good())).toEqual([]);
  });

  test.each([
    ["missing wrapped data keys", { DATA_ENCRYPTION_KEYS_WRAPPED: undefined }, /DATA_ENCRYPTION_KEYS_WRAPPED is not set/],
    ["missing wrapped blind key", { BLIND_INDEX_KEY_WRAPPED: undefined }, /BLIND_INDEX_KEY_WRAPPED is not set/],
    ["a malformed list", { DATA_ENCRYPTION_KEYS_WRAPPED: "no-colon" }, /must look like/],
    ["a bad id", { DATA_ENCRYPTION_KEYS_WRAPPED: "bad id!:AAAA" }, /must look like/],
    ["a duplicate id", { DATA_ENCRYPTION_KEYS_WRAPPED: "v1:AAAA,v1:BBBB" }, /lists "v1" twice/],
    ["plaintext keys left in the environment", { DATA_ENCRYPTION_KEYS: "v1:AAAA" }, /must be removed/],
    ["a plaintext blind key left in the environment", { BLIND_INDEX_KEY: "AAAA" }, /must be removed/],
    ["production without a pinned KMS key", { NODE_ENV: "production", KMS_KEY_ID: undefined }, /KMS_KEY_ID must be set in production/],
  ])("refuses %s", (_label, over, message) => {
    expect(findKmsConfigProblems({ ...good(), ...over }).join(" ")).toMatch(message);
  });
});

describe("start-up checks and provider selection", () => {
  const kms = fakeKms();

  test("with KEY_PROVIDER=aws-kms the environment keys are not required", () => {
    const problems = findConfigProblems({ ...envFor(kms), NODE_ENV: "development" });
    expect(problems).toEqual([]);
  });

  test("with KMS selected, a missing wrapped key is a start-up problem", () => {
    expect(findConfigProblems({ KEY_PROVIDER: "aws-kms", NODE_ENV: "development" }).join(" ")).toMatch(/DATA_ENCRYPTION_KEYS_WRAPPED is not set/);
  });

  test("an unknown provider name is refused", async () => {
    expect(findConfigProblems({ KEY_PROVIDER: "vault", NODE_ENV: "development" }).join(" ")).toMatch(/KEY_PROVIDER must be/);
    await expect(initKeyProvider({ KEY_PROVIDER: "vault" })).rejects.toThrow(/KEY_PROVIDER must be/);
  });

  test("the default provider is the environment one", async () => {
    const provider = await initKeyProvider({ NODE_ENV: "test" });
    expect(provider.source).toBe("env");
  });
});

describe("wrapping (scripts/kmsWrapKeys.js)", () => {
  test("generate returns only ciphertext, which opens with the matching context and no other", async () => {
    const kms = fakeKms();
    const blob = await generateWrappedKey(kms, "alias/medpilot", dataKeyPurpose("v1"));
    const env = { KEY_PROVIDER: "aws-kms", KMS_KEY_ID: "alias/medpilot", DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${blob}`, BLIND_INDEX_KEY_WRAPPED: await generateWrappedKey(kms, "alias/medpilot", BLIND_PURPOSE) };
    const provider = await createKmsKeyProvider({ env, client: kms, sleepFn: noSleep });
    expect(provider.getKey("v1")).toHaveLength(32);
    const wrongPurpose = { ...env, DATA_ENCRYPTION_KEYS_WRAPPED: `v2:${blob}` };
    await expect(createKmsKeyProvider({ env: wrongPurpose, client: kms, sleepFn: noSleep })).rejects.toThrow(/could not open/);
  });

  test("two generated keys differ", async () => {
    const kms = fakeKms();
    const a = await generateWrappedKey(kms, "alias/medpilot", dataKeyPurpose("v1"));
    const b = await generateWrappedKey(kms, "alias/medpilot", dataKeyPurpose("v1"));
    expect(a).not.toBe(b);
  });

  test("wrapping an existing key returns a blob that unwraps to the same bytes", async () => {
    const kms = fakeKms();
    const blob = await wrapExistingKey(kms, "alias/medpilot", raw.v1, dataKeyPurpose("v1"));
    const blind = await wrapExistingKey(kms, "alias/medpilot", raw.blind, BLIND_PURPOSE);
    const provider = await createKmsKeyProvider({
      env: { KEY_PROVIDER: "aws-kms", KMS_KEY_ID: "alias/medpilot", DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${blob}`, BLIND_INDEX_KEY_WRAPPED: blind },
      client: kms,
      sleepFn: noSleep,
    });
    expect(provider.getKey("v1").equals(raw.v1)).toBe(true);
    expect(provider.blindIndexKey().equals(raw.blind)).toBe(true);
  });
});

describe("fail-closed behaviour (security review)", () => {
  const kms = fakeKms();
  const realEnv = { ...process.env };
  afterEach(() => {
    for (const key of ["KEY_PROVIDER", "KMS_DEPLOYMENT"]) {
      if (realEnv[key] === undefined) delete process.env[key];
      else process.env[key] = realEnv[key];
    }
  });

  test("with KMS selected, asking for a key before the keys are loaded is an error, never another key", () => {
    process.env.KEY_PROVIDER = "aws-kms";
    setKeyProvider(null);
    const { getKeyProvider } = require("../utils/encryption/keyProvider");
    expect(() => getKeyProvider()).toThrow(/not initialised/);
  });

  test("KMS settings left in place while KEY_PROVIDER is not aws-kms are refused in production (a half-finished migration)", () => {
    const half = { NODE_ENV: "production", ...envFor(kms), KEY_PROVIDER: undefined, DATA_ENCRYPTION_KEYS: `v1:${raw.v1.toString("base64")}`, BLIND_INDEX_KEY: raw.blind.toString("base64") };
    expect(findConfigProblems(half).join(" ")).toMatch(/KMS settings are present but KEY_PROVIDER is not aws-kms/);
    const emptyProvider = { ...half, KEY_PROVIDER: "" };
    expect(findConfigProblems(emptyProvider).join(" ")).toMatch(/KMS settings are present but KEY_PROVIDER is not aws-kms/);
  });

  test("plain environment keys with no KMS settings are still fine in production", () => {
    const plain = {
      NODE_ENV: "production",
      DATA_ENCRYPTION_KEYS: `v1:${raw.v1.toString("base64")}`,
      BLIND_INDEX_KEY: raw.blind.toString("base64"),
      JWT_SECRET: "j".repeat(40),
      CLIENT_URL: "https://app.example",
      DATABASE_URL: "postgresql://app:strong-password@db:5432/medpilot",
    };
    expect(findConfigProblems(plain)).toEqual([]);
  });

  test("a blob wrapped for one deployment does not open in another that uses the same KMS key", async () => {
    process.env.KMS_DEPLOYMENT = "prod";
    const prodBlob = await wrapExistingKey(kms, "alias/medpilot", raw.v1, dataKeyPurpose("v1"));
    const blind = await wrapExistingKey(kms, "alias/medpilot", raw.blind, BLIND_PURPOSE);
    const env = (extra) => ({ KEY_PROVIDER: "aws-kms", KMS_KEY_ID: "alias/medpilot", DATA_ENCRYPTION_KEYS_WRAPPED: `v1:${prodBlob}`, BLIND_INDEX_KEY_WRAPPED: blind, ...extra });

    const prod = await createKmsKeyProvider({ env: env({ KMS_DEPLOYMENT: "prod" }), client: kms, sleepFn: noSleep });
    expect(prod.getKey("v1").equals(raw.v1)).toBe(true);
    await expect(createKmsKeyProvider({ env: env({ KMS_DEPLOYMENT: "staging" }), client: kms, sleepFn: noSleep })).rejects.toThrow(/could not open the key blob/);
    await expect(createKmsKeyProvider({ env: env({}), client: kms, sleepFn: noSleep })).rejects.toThrow(/could not open the key blob/);
  });

  test.each(["UnrecognizedClientException", "ExpiredTokenException", "InvalidKeyUsageException"])("%s is permanent: not retried, and not described as unreachable", async (name) => {
    const failing = fakeKms({ failures: [awsError(name), awsError(name), awsError(name)] });
    await expect(createKmsKeyProvider({ env: envFor(failing), client: failing, sleepFn: noSleep })).rejects.toThrow(/Cannot unwrap/);
    expect(failing.calls).toHaveLength(1);
    await createKmsKeyProvider({ env: envFor(fakeKms()), client: fakeKms(), sleepFn: noSleep }); // sanity: the fake itself still works
  });

  test("the server loads the keys before it starts listening", () => {
    const source = require("fs").readFileSync(require("path").join(__dirname, "..", "server.js"), "utf8");
    const init = source.indexOf("await initKeyProvider()");
    expect(init).toBeGreaterThan(-1);
    expect(init).toBeLessThan(source.indexOf("app.listen"));
    expect(init).toBeGreaterThan(source.indexOf("assertSafeConfig()"));
  });
});
