#!/usr/bin/env node
/**
 * Seeds (or removes) a fictional hospital for demonstrations.
 *
 *   node scripts/seedDemo.js                 create the demo accounts and patients
 *   node scripts/seedDemo.js --reset         remove the demo data, then create it again
 *   node scripts/seedDemo.js --remove        remove the demo data and stop
 *
 * Password for every demo account: DEMO_PASSWORD from the environment, otherwise a random one printed once.
 * Refuses to run when NODE_ENV=production unless --allow-production is given (a throwaway demo deployment only).
 * Needs the same environment as the API: DATABASE_URL, DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY.
 */
require("../utils/loadEnv").loadEnv();
const crypto = require("crypto");
const prisma = require("../utils/prisma");
const { seedDemo, removeDemoData } = require("../database/seedDemo");

async function main() {
  await require("../utils/encryption/keyProvider").initKeyProvider();
  const args = new Set(process.argv.slice(2));
  const log = (message) => console.log(`  ${message}`);

  if (args.has("--reset") || args.has("--remove")) {
    const removed = await removeDemoData();
    console.log(`Removed ${removed.users} demo accounts and ${removed.patients} demo patients.`);
    if (args.has("--remove")) return;
  }

  const generated = !process.env.DEMO_PASSWORD;
  const password = process.env.DEMO_PASSWORD || crypto.randomBytes(9).toString("base64url");
  const result = await seedDemo({ password, allowProduction: args.has("--allow-production"), log });

  if (result.skipped) {
    console.log(result.reason);
    return;
  }
  console.log(`\nSeeded ${result.users} accounts and ${result.patients} patients.\n`);
  console.table(result.accounts);
  console.log(generated ? `Password for every account (shown once): ${password}` : "Password for every account: the value of DEMO_PASSWORD.");
  console.log("The system administrator is created from SYSTEM_ADMIN_* when the API starts.");
}

main()
  .catch((error) => {
    console.error(`Seeding failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
