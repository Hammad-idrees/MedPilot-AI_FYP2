#!/usr/bin/env node
/**
 * One-off (and re-runnable) migration for field-level encryption.
 *
 *   node scripts/encryptExistingData.js --dry-run     report what would change, write nothing
 *   node scripts/encryptExistingData.js               encrypt plaintext rows, fill blind-index hashes
 *   node scripts/encryptExistingData.js --rotate      also re-encrypt rows written with an older key id
 *
 * Safe to run more than once: rows that are already encrypted with the current key are left alone.
 * BACK UP THE DATABASE FIRST, and try it on a copy before production. Keep the old key in
 * DATA_ENCRYPTION_KEYS until a --rotate run has finished.
 */
require("../utils/loadEnv").loadEnv();
const { basePrisma } = require("../utils/prisma");
const { ENCRYPTED_FIELDS, BLIND_INDEXES } = require("../utils/encryption/encryptedFields");
const { encryptString, decryptString, isEncrypted, keyIdOf, blindIndex } = require("../utils/encryption/fieldCrypto");
const { getKeyProvider } = require("../utils/encryption/keyProvider");

const BATCH_SIZE = 200;
const delegateName = (model) => model.charAt(0).toLowerCase() + model.slice(1);

function planRowUpdate(model, row, { rotate }) {
  const currentKeyId = getKeyProvider().currentKeyId();
  const data = {};

  for (const field of ENCRYPTED_FIELDS[model]) {
    const stored = row[field];
    if (typeof stored !== "string") continue;
    const context = `${model}.${field}`;
    if (!isEncrypted(stored)) {
      data[field] = encryptString(stored, context);
    } else if (rotate && keyIdOf(stored) !== currentKeyId) {
      data[field] = encryptString(decryptString(stored, context), context);
    }
  }

  for (const [field, { column, label, normalize }] of Object.entries(BLIND_INDEXES[model] ?? {})) {
    const stored = row[field];
    if (typeof stored !== "string") continue;
    const digits = normalize(decryptString(stored, `${model}.${field}`));
    const expected = digits ? blindIndex(label, digits) : null;
    if (row[column] !== expected) data[column] = expected;
  }
  return data;
}

async function encryptExistingData({ prisma = basePrisma, dryRun = false, rotate = false, log = () => {} } = {}) {
  const summary = { rowsScanned: 0, rowsUpdated: 0, conflicts: [] };

  for (const model of Object.keys(ENCRYPTED_FIELDS)) {
    const delegate = prisma[delegateName(model)];
    let cursor = null;
    for (;;) {
      const rows = await delegate.findMany({
        take: BATCH_SIZE,
        orderBy: { id: "asc" },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1].id;

      for (const row of rows) {
        summary.rowsScanned += 1;
        const data = planRowUpdate(model, row, { rotate });
        if (Object.keys(data).length === 0) continue;
        if (dryRun) {
          summary.rowsUpdated += 1;
          continue;
        }
        try {
          await delegate.update({ where: { id: row.id }, data });
          summary.rowsUpdated += 1;
        } catch (error) {
          if (error.code !== "P2002") throw error;
          // two legacy patients whose CNICs differ only in formatting now hash to the same value
          summary.conflicts.push({ model, id: row.id, detail: String(error.meta?.target ?? "unique constraint") });
        }
      }
      log(`${model}: ${summary.rowsScanned} rows scanned so far`);
    }
  }
  return summary;
}

async function main() {
  await require("../utils/encryption/keyProvider").initKeyProvider();
  const dryRun = process.argv.includes("--dry-run");
  const rotate = process.argv.includes("--rotate");
  const summary = await encryptExistingData({ dryRun, rotate, log: (m) => console.log(m) });
  console.log(`${dryRun ? "[dry run] would update" : "Updated"} ${summary.rowsUpdated} of ${summary.rowsScanned} rows.`);
  if (summary.conflicts.length) {
    console.error("Rows skipped because of duplicate CNICs (resolve these by hand, then re-run):");
    summary.conflicts.forEach((c) => console.error(`  ${c.model} id=${c.id} (${c.detail})`));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => basePrisma.$disconnect());
}

module.exports = { encryptExistingData, planRowUpdate };
