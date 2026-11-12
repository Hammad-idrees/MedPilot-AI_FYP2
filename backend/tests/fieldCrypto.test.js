const { createEnvKeyProvider, setKeyProvider } = require("../utils/encryption/keyProvider");
const { encryptString, decryptString, isEncrypted, keyIdOf, blindIndex } = require("../utils/encryption/fieldCrypto");
const { encryptData, rewriteWhere, decryptResult } = require("../utils/encryption/prismaEncryption");

const b64 = (byte) => Buffer.alloc(32, byte).toString("base64");

afterEach(() => setKeyProvider(null));

describe("fieldCrypto", () => {
  test("round-trips text, including unicode", () => {
    const text = "محمد علی خان — allergic to penicillin";
    const stored = encryptString(text, "Patient.allergies");
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain("penicillin");
    expect(decryptString(stored, "Patient.allergies")).toBe(text);
  });

  test("uses a fresh IV, so equal values give different ciphertexts", () => {
    expect(encryptString("same", "Patient.fullName")).not.toBe(encryptString("same", "Patient.fullName"));
  });

  test("leaves null and undefined alone", () => {
    expect(encryptString(null, "x")).toBeNull();
    expect(encryptString(undefined, "x")).toBeUndefined();
  });

  test("always encrypts, even text that looks like ciphertext (user input is never trusted as already encrypted)", () => {
    const hostile = "enc:a:b:c:d";
    const stored = encryptString(hostile, "Patient.fullName");
    expect(stored).not.toBe(hostile);
    expect(decryptString(stored, "Patient.fullName")).toBe(hostile);
  });

  test("returns legacy plaintext unchanged so rows can be migrated gradually", () => {
    expect(decryptString("plain old value", "Patient.fullName")).toBe("plain old value");
  });

  test("refuses a ciphertext moved into another column", () => {
    const stored = encryptString("35202-1111111-1", "Patient.cnic");
    expect(() => decryptString(stored, "Patient.fullName")).toThrow(/Could not decrypt/);
  });

  test("detects tampering", () => {
    const parts = encryptString("secret", "Patient.fullName").split(":");
    parts[4] = Buffer.from("tampered!").toString("base64url");
    expect(() => decryptString(parts.join(":"), "Patient.fullName")).toThrow(/Could not decrypt/);
    expect(() => decryptString("enc:only:three", "Patient.fullName")).toThrow(/Malformed/);
  });

  test("blind index is deterministic, keyed and separated by label", () => {
    expect(blindIndex("a", "123")).toBe(blindIndex("a", "123"));
    expect(blindIndex("a", "123")).not.toBe(blindIndex("b", "123"));
    expect(blindIndex("a", "123")).toMatch(/^[0-9a-f]{64}$/);
    setKeyProvider(createEnvKeyProvider({ DATA_ENCRYPTION_KEYS: `v1:${b64(1)}`, BLIND_INDEX_KEY: b64(2) }));
    const first = blindIndex("a", "123");
    setKeyProvider(createEnvKeyProvider({ DATA_ENCRYPTION_KEYS: `v1:${b64(1)}`, BLIND_INDEX_KEY: b64(3) }));
    expect(blindIndex("a", "123")).not.toBe(first);
  });
});

describe("key rotation", () => {
  const env = (keys, extra = {}) => ({ DATA_ENCRYPTION_KEYS: keys, BLIND_INDEX_KEY: b64(9), ...extra });

  test("old values stay readable after a new key becomes current", () => {
    setKeyProvider(createEnvKeyProvider(env(`v1:${b64(1)}`)));
    const old = encryptString("hello", "Patient.fullName");
    expect(keyIdOf(old)).toBe("v1");

    setKeyProvider(createEnvKeyProvider(env(`v1:${b64(1)},v2:${b64(2)}`)));
    expect(decryptString(old, "Patient.fullName")).toBe("hello");
    expect(keyIdOf(encryptString("new", "Patient.fullName"))).toBe("v2");
  });

  test("a value whose key was removed fails loudly", () => {
    setKeyProvider(createEnvKeyProvider(env(`v1:${b64(1)}`)));
    const old = encryptString("hello", "Patient.fullName");
    setKeyProvider(createEnvKeyProvider(env(`v2:${b64(2)}`)));
    expect(() => decryptString(old, "Patient.fullName")).toThrow(/No encryption key with id "v1"/);
  });

  test("rejects malformed configuration", () => {
    expect(() => createEnvKeyProvider({ NODE_ENV: "production" })).toThrow(/DATA_ENCRYPTION_KEYS is not set/);
    expect(() => createEnvKeyProvider(env("v1:short"))).toThrow(/32 random bytes/);
    expect(() => createEnvKeyProvider(env(`v1:${b64(1)},v1:${b64(2)}`))).toThrow(/twice/);
    expect(() => createEnvKeyProvider(env(`v1:${b64(1)}`, { DATA_ENCRYPTION_KEY_ID: "v9" }))).toThrow(/not in/);
    expect(() => createEnvKeyProvider({ DATA_ENCRYPTION_KEYS: `v1:${b64(1)}` })).toThrow(/BLIND_INDEX_KEY/);
  });
});

describe("prisma encryption transforms", () => {
  test("encryptData encrypts configured columns, adds hashes and leaves other columns alone", () => {
    const out = encryptData("Patient", { fullName: "Ali", cnic: "35202-1111111-1", phoneNumber: "0300-1234567", weight: 70 });
    expect(isEncrypted(out.fullName)).toBe(true);
    expect(isEncrypted(out.cnic)).toBe(true);
    expect(out.weight).toBe(70);
    expect(out.cnicHash).toBe(blindIndex("patient.cnic", "3520211111111"));
    expect(out.phoneHash).toBe(blindIndex("patient.phone", "03001234567"));
  });

  test("the cnic hash ignores formatting", () => {
    const a = encryptData("Patient", { cnic: "35202-1111111-1" });
    const b = encryptData("Patient", { cnic: "3520211111111" });
    expect(a.cnicHash).toBe(b.cnicHash);
  });

  test("encrypts { set } updates and nested creates", () => {
    const out = encryptData("Patient", {
      allergies: { set: "penicillin" },
      visits: { create: [{ summary: "cough", doctorId: 1 }] },
    });
    expect(isEncrypted(out.allergies.set)).toBe(true);
    expect(isEncrypted(out.visits.create[0].summary)).toBe(true);
    expect(out.visits.create[0].doctorId).toBe(1);
  });

  test("clearing a column clears its hash", () => {
    expect(encryptData("Patient", { phoneNumber: null }).phoneHash).toBeNull();
  });

  test("rewriteWhere turns cnic and phone lookups into hash lookups", () => {
    const cnic = rewriteWhere("Patient", { cnic: "35202-1111111-1" });
    expect(cnic).toEqual({ cnicHash: blindIndex("patient.cnic", "3520211111111") });
    const either = rewriteWhere("Patient", { OR: [{ phoneNumber: "0300-1234567" }, { id: { not: 3 } }] });
    expect(either.OR[0]).toEqual({ phoneHash: blindIndex("patient.phone", "03001234567") });
    expect(either.OR[1]).toEqual({ id: { not: 3 } });
  });

  test("rewriteWhere refuses searches it cannot answer", () => {
    expect(() => rewriteWhere("Patient", { fullName: { contains: "ali" } })).toThrow(/stored encrypted/);
    expect(() => rewriteWhere("Patient", { cnic: { contains: "352" } })).toThrow(/stored encrypted/);
    expect(() => rewriteWhere("Visit", { patient: { fullName: "x" } })).toThrow(/stored encrypted/);
  });

  test("rewriteWhere still allows null checks on encrypted columns", () => {
    expect(rewriteWhere("Patient", { allergies: null })).toEqual({ allergies: null });
    expect(rewriteWhere("Patient", { allergies: { not: null } })).toEqual({ allergies: { not: null } });
  });

  test("decryptResult decrypts nested relations and hides hashes", () => {
    const stored = encryptData("Patient", { fullName: "Ali", cnic: "1" });
    const visit = encryptData("Visit", { summary: "cough" });
    const out = decryptResult("Visit", { id: 1, summary: visit.summary, patient: { fullName: stored.fullName, cnicHash: stored.cnicHash } });
    expect(out.summary).toBe("cough");
    expect(out.patient.fullName).toBe("Ali");
    expect(out.patient.cnicHash).toBeUndefined();
  });
});
