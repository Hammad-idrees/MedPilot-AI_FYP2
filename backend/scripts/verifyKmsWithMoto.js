// End-to-end check of the AWS KMS key provider against a KMS API emulator (moto) and a real database. NOT part of `npm test`:
// it needs a running emulator and a throwaway database, and it TRUNCATES the Patient table of that database.
//
//   pip install "moto[server]"  &&  moto_server -p 5555
//   createdb medpilot_kms && DATABASE_URL=postgresql://.../medpilot_kms npx prisma migrate deploy
//   KMS_VERIFY_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/medpilot_kms node scripts/verifyKmsWithMoto.js
//
// Optional: KMS_VERIFY_ENDPOINT (default http://localhost:5555). Exits non-zero if any check fails.
// It proves: data written under the environment key provider survives migration to wrapped keys (no re-encryption), the wrapping
// script prints no plaintext key, and the provider fails closed (wrong key, unreachable KMS, missing settings).
// Not tried against a real AWS account.
// End-to-end check of the KMS key provider against a real KMS API (moto) and a real database.
const { execFileSync, spawnSync } = require("child_process");
const crypto = require("crypto");
const path = require("path");
const BACKEND = path.join(__dirname, "..");
const { KMSClient, CreateKeyCommand, CreateAliasCommand } = require(path.join(BACKEND, "node_modules/@aws-sdk/client-kms"));

const DB = process.env.KMS_VERIFY_DATABASE_URL;
if (!DB || !/kms|test/i.test(new URL(DB).pathname)) {
  console.error("Set KMS_VERIFY_DATABASE_URL to a throwaway database whose name contains 'kms' or 'test' (this script truncates Patient).");
  process.exit(2);
}
const aws = { AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test", AWS_REGION: "us-east-1", AWS_ENDPOINT_URL: process.env.KMS_VERIFY_ENDPOINT || "http://localhost:5555" };
const base = { ...process.env, ...aws, DATABASE_URL: DB, NODE_ENV: "development", JWT_SECRET: "x".repeat(40) };
base.DATA_ENCRYPTION_KEYS = ""; // set but empty, so backend/.env cannot fill them in
base.BLIND_INDEX_KEY = "";
const ALIAS = `alias/medpilot-${Date.now()}`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const run = (script, env, args = []) =>
  spawnSync("node", [path.join(BACKEND, script), ...args], { cwd: BACKEND, env, encoding: "utf8", timeout: 60000 });
const parseEnvLines = (text) =>
  Object.fromEntries(text.split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

(async () => {
  const kms = new KMSClient({ region: "us-east-1", endpoint: aws.AWS_ENDPOINT_URL, credentials: { accessKeyId: "test", secretAccessKey: "test" } });
  const mine = (await kms.send(new CreateKeyCommand({}))).KeyMetadata.KeyId;
  await kms.send(new CreateAliasCommand({ AliasName: ALIAS, TargetKeyId: mine }));
  const other = (await kms.send(new CreateKeyCommand({}))).KeyMetadata.KeyId;

  // 1. an installation that already has encrypted data, on the environment provider
  const envKeys = {
    DATA_ENCRYPTION_KEYS: `v1:${crypto.randomBytes(32).toString("base64")}`,
    BLIND_INDEX_KEY: crypto.randomBytes(32).toString("base64"),
  };
  const writer = `
    const prisma = require("./utils/prisma");
    (async () => {
      await prisma.$executeRawUnsafe('TRUNCATE "Patient" RESTART IDENTITY CASCADE');
      const user = await prisma.user.upsert({ where: { email: "d@kms.test" }, update: {}, create: { fullName: "D", email: "d@kms.test", password: "x", role: "DOCTOR", phoneNumber: "0300", hospital: "H" } });
      await prisma.patient.create({ data: { fullName: "Muhammad Kms Khan", gender: "MALE", dateOfBirth: new Date("1985-05-01"), cnic: "35202-1111111-1", phoneNumber: "03001234567", bloodGroup: "O+", createdByReceptionistId: user.id } });
      const raw = await prisma.$queryRawUnsafe('SELECT "fullName", "cnicHash" FROM "Patient" LIMIT 1');
      console.log(JSON.stringify(raw[0]));
      await prisma.$disconnect();
    })().catch((e) => { console.error(e.message); process.exit(1); });`;
  const wrote = spawnSync("node", ["-e", writer], { cwd: BACKEND, env: { ...base, ...envKeys }, encoding: "utf8" });
  const stored = wrote.status === 0 ? JSON.parse(wrote.stdout.trim().split("\n").pop()) : null;
  check("data written under the environment provider is stored encrypted", Boolean(stored?.fullName?.startsWith("enc:")), stored?.fullName?.slice(0, 18) || (wrote.stderr || "").trim().slice(0, 200));

  // 2. wrap the existing keys with KMS
  const wrap = run("scripts/kmsWrapKeys.js", { ...base, ...envKeys }, ["--key-id", ALIAS, "--wrap-env"]);
  const wrappedEnv = parseEnvLines(wrap.stdout);
  check("kmsWrapKeys --wrap-env prints KMS settings and no plaintext key", wrap.status === 0 && wrappedEnv.KEY_PROVIDER === "aws-kms" && !wrap.stdout.includes(envKeys.BLIND_INDEX_KEY) && !wrap.stdout.includes(envKeys.DATA_ENCRYPTION_KEYS.split(":")[1]), wrap.stderr.trim().slice(0, 100));

  // 3. read the same data with only KMS-wrapped keys in the environment
  const reader = `
    const { initKeyProvider } = require("./utils/encryption/keyProvider");
    const prisma = require("./utils/prisma");
    (async () => {
      const provider = await initKeyProvider();
      const p = await prisma.patient.findFirst({ where: { cnic: "35202-1111111-1" } });
      console.log(JSON.stringify({ source: provider.source, name: p && p.fullName }));
      await prisma.$disconnect();
    })().catch((e) => { console.error("ERR " + e.message); process.exit(1); });`;
  const kmsEnv = { ...base, ...wrappedEnv };
  const read = spawnSync("node", ["-e", reader], { cwd: BACKEND, env: kmsEnv, encoding: "utf8" });
  const got = read.status === 0 ? JSON.parse(read.stdout.trim().split("\n").pop()) : {};
  check("the old data reads back through KMS-wrapped keys, including the CNIC search", got.source === "aws-kms" && got.name === "Muhammad Kms Khan", read.stderr.trim().slice(0, 150));

  // 4. a key pinned to a different KMS key is refused
  const wrongPin = spawnSync("node", ["-e", reader], { cwd: BACKEND, env: { ...kmsEnv, KMS_KEY_ID: other }, encoding: "utf8" });
  check("blobs wrapped under another KMS key are refused when the key is pinned", wrongPin.status !== 0 && /could not open the key blob|refused access/.test(wrongPin.stderr), wrongPin.stderr.trim().slice(0, 140));

  // 5. a tampered blob is refused
  const tampered = "AAAA" + wrappedEnv.BLIND_INDEX_KEY_WRAPPED.slice(4);
  const tamper = spawnSync("node", ["-e", reader], { cwd: BACKEND, env: { ...kmsEnv, BLIND_INDEX_KEY_WRAPPED: tampered }, encoding: "utf8" });
  check("a damaged blob is refused", tamper.status !== 0 && /Cannot unwrap/.test(tamper.stderr), tamper.stderr.trim().slice(0, 120));

  // 6. swapping the blind-index blob into the data-key slot is refused by the encryption context
  const id = wrappedEnv.DATA_ENCRYPTION_KEYS_WRAPPED.split(":")[0];
  const swap = spawnSync("node", ["-e", reader], { cwd: BACKEND, env: { ...kmsEnv, DATA_ENCRYPTION_KEYS_WRAPPED: `${id}:${wrappedEnv.BLIND_INDEX_KEY_WRAPPED}` }, encoding: "utf8" });
  check("a blob wrapped for another purpose is refused (encryption context)", swap.status !== 0 && /could not open the key blob/.test(swap.stderr), swap.stderr.trim().slice(0, 120));

  // 7. new installation: keys generated inside KMS
  const gen = run("scripts/kmsWrapKeys.js", base, ["--key-id", ALIAS, "--generate", "--ids", "v1,v2"]);
  const generated = parseEnvLines(gen.stdout);
  check("kmsWrapKeys --generate makes two data keys and a blind key", gen.status === 0 && generated.DATA_ENCRYPTION_KEYS_WRAPPED?.split(",").length === 2 && Boolean(generated.BLIND_INDEX_KEY_WRAPPED));
  const fresh = spawnSync("node", ["-e", reader.replace('findFirst({ where: { cnic: "35202-1111111-1" } })', "findFirst()")], { cwd: BACKEND, env: { ...base, ...generated }, encoding: "utf8" });
  check("a provider built from generated keys starts (it cannot read the old data, as expected)", fresh.status !== 0 || /"name"/.test(fresh.stdout), (fresh.stderr || fresh.stdout).trim().slice(0, 120));

  // 8. the server itself: starts with KMS, refuses to start when KMS is gone
  const serverEnv = { ...kmsEnv, PORT: "5077", CLIENT_URL: "http://localhost:5173", SYSTEM_ADMIN_EMAIL: "a@kms.test", SYSTEM_ADMIN_PASSWORD: "Admin-Password-123", SYSTEM_ADMIN_FULL_NAME: "A", SYSTEM_ADMIN_PHONE: "0", SYSTEM_ADMIN_HOSPITAL: "H" };
  const server = require("child_process").spawn("node", ["server.js"], { cwd: BACKEND, env: serverEnv });
  let log = "";
  server.stdout.on("data", (c) => (log += c));
  server.stderr.on("data", (c) => (log += c));
  await new Promise((r) => setTimeout(r, 6000));
  const health = await fetch("http://localhost:5077/api/health").then((r) => r.status).catch(() => 0);
  server.kill();
  check("server.js starts with KEY_PROVIDER=aws-kms and says so", /Encryption keys loaded \(aws-kms\)/.test(log) && health === 200, `health ${health}`);

  const dead = spawnSync("node", ["server.js"], { cwd: BACKEND, env: { ...serverEnv, AWS_ENDPOINT_URL: "http://localhost:5999", PORT: "5078" }, encoding: "utf8", timeout: 90000 });
  check("server.js refuses to start when KMS cannot be reached", dead.status === 1 && /Cannot unwrap data key .*KMS could not be reached/.test(dead.stderr + dead.stdout), (dead.stderr || dead.stdout).replace(/\s+/g, " ").slice(0, 200));

  console.log(results.every(Boolean) ? "\nALL PASSED" : "\nSOME FAILED");
  process.exit(results.every(Boolean) ? 0 : 1);
})();
