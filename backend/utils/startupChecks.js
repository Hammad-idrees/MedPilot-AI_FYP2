const { createEnvKeyProvider } = require("./encryption/keyProvider");
const { findKmsConfigProblems } = require("./encryption/kmsKeyProvider");

const MIN_JWT_SECRET_LENGTH = 32;
const MIN_ADMIN_PASSWORD_LENGTH = 12;
const PLACEHOLDER = /change[-_ ]?me|example|placeholder|secret123|password123/i;

/**
 * Problems that should stop the server from starting. Encryption keys are checked in every
 * environment (starting without them would store data that cannot be read back); the rest only in
 * production, where a placeholder secret means anyone can forge a login.
 *
 * @returns {string[]} human-readable problems; empty when the configuration is acceptable
 */
function findConfigProblems(env = process.env) {
  const problems = [];

  const keyProvider = env.KEY_PROVIDER || "env";
  // KMS settings present but KMS not selected: a half-finished migration that would run on the plaintext keys. Refused in production.
  if (keyProvider === "env" && env.NODE_ENV === "production" && (env.DATA_ENCRYPTION_KEYS_WRAPPED || env.BLIND_INDEX_KEY_WRAPPED || env.KMS_KEY_ID)) {
    problems.push("KMS settings are present but KEY_PROVIDER is not aws-kms: set KEY_PROVIDER=aws-kms and remove the plaintext keys, or remove the KMS settings");
  }
  if (keyProvider === "aws-kms") {
    problems.push(...findKmsConfigProblems(env));
  } else if (keyProvider !== "env") {
    problems.push(`KEY_PROVIDER must be "env" or "aws-kms", not "${keyProvider}"`);
  } else {
    try {
      createEnvKeyProvider(env);
    } catch (error) {
      problems.push(error.message);
    }
  }

  if (env.NODE_ENV !== "production") return problems;

  const jwt = env.JWT_SECRET || "";
  if (jwt.length < MIN_JWT_SECRET_LENGTH) problems.push(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters`);
  else if (PLACEHOLDER.test(jwt)) problems.push("JWT_SECRET is still a placeholder value");

  const adminPassword = env.SYSTEM_ADMIN_PASSWORD;
  if (adminPassword && (adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH || PLACEHOLDER.test(adminPassword))) {
    problems.push(`SYSTEM_ADMIN_PASSWORD must be a real password of at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`);
  }

  if (!env.CLIENT_URL) problems.push("CLIENT_URL must be set so CORS only allows your frontend");
  if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set");
  else if (/\/\/postgres:postgres@/.test(env.DATABASE_URL)) problems.push("DATABASE_URL still uses the default postgres:postgres credentials");

  return problems;
}

function assertSafeConfig(env = process.env) {
  const problems = findConfigProblems(env);
  if (problems.length) {
    throw new Error(`Refusing to start, configuration problems:\n - ${problems.join("\n - ")}`);
  }
}

module.exports = { findConfigProblems, assertSafeConfig };
