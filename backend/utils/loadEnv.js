// Loads backend/.env into process.env for development and production, and never under test: the file holds real keys
// and settings (an encryption key, a time zone, service URLs) that must not change what the tests see.
const dotenv = require("dotenv");

function loadEnv({ nodeEnv = process.env.NODE_ENV, path } = {}) {
  if (nodeEnv === "test") return { loaded: false, reason: "test environment" };
  const result = dotenv.config({ quiet: true, ...(path ? { path } : {}) });
  return { loaded: !result.error };
}

module.exports = { loadEnv };
