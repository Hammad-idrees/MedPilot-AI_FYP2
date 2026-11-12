// Prisma's client reads backend/.env by itself, both when its module is loaded and whenever a client is created.
// Outside tests that is harmless (utils/loadEnv.js has already loaded the same file). Under test it would put the
// developer's real keys, time zone and DATABASE_URL into the run, so tests would behave differently on a machine
// that has a .env file, and a database test could even reach the developer's own database.
// Under test this runs `fn` and removes every variable that appeared during it: dotenv never overwrites a variable
// that is already set, so whatever the test set itself (DATABASE_URL = TEST_DATABASE_URL, for one) is kept.
function withoutPrismaDotenv(fn) {
  if (process.env.NODE_ENV !== "test") return fn();
  const before = new Set(Object.keys(process.env));
  try {
    return fn();
  } finally {
    for (const name of Object.keys(process.env)) if (!before.has(name)) delete process.env[name];
  }
}

module.exports = { withoutPrismaDotenv };
