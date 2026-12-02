#!/usr/bin/env node
/**
 * Adds the fictional patients the predictive-analytics demonstration needs (risk profiles, UACR, 12 to 24 months of creatinine,
 * HbA1c and blood pressure). Run the main demo seed first.
 *
 *   node scripts/seedPredictiveDemo.js            add the patients (safe to run again)
 *   node scripts/seedPredictiveDemo.js --remove   remove only these patients and stop
 *
 * Refuses to run when NODE_ENV=production. Needs the same environment as the API: DATABASE_URL, DATA_ENCRYPTION_KEYS, BLIND_INDEX_KEY.
 * It creates no risk assessments, outcomes or recalibrations: the performance screens say "not enough data yet" until real ones exist.
 */
require("../utils/loadEnv").loadEnv();
const prisma = require("../utils/prisma");
const { seedPredictiveDemo, removePredictiveDemo } = require("../database/seedPredictiveDemo");

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demonstration data in production.");
  await require("../utils/encryption/keyProvider").initKeyProvider();

  if (process.argv.includes("--remove")) {
    const removed = await removePredictiveDemo();
    console.log(`Removed ${removed.patients} predictive demo patients.`);
    return;
  }

  const { patients } = await seedPredictiveDemo({ log: (message) => console.log(`  ${message}`) });
  const created = patients.filter((p) => p.created).length;
  console.log(`\n${created} patients created, ${patients.length - created} already present.`);
  console.log("Sign in as the demo doctor (doctor@demo.medpilot.local) and open Predictive analytics.");
}

main()
  .catch((error) => {
    console.error(`Seeding failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
