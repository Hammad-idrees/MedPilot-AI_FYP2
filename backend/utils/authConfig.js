// Tunable auth limits. Read lazily so tests can override them through the environment.
const intFromEnv = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const authConfig = {
  accessTokenTtlSeconds: () => intFromEnv("ACCESS_TOKEN_TTL_SECONDS", 15 * 60),
  // sliding: each refresh extends the session by this much
  refreshTokenTtlSeconds: () => intFromEnv("REFRESH_TOKEN_TTL_SECONDS", 12 * 60 * 60),
  // a session can be renewed this long after login, however often it is used
  sessionAbsoluteTtlSeconds: () => intFromEnv("SESSION_ABSOLUTE_TTL_SECONDS", 7 * 24 * 60 * 60),
  // a just-rotated refresh token presented again within this window is a lost response or a second tab, not theft
  refreshGraceSeconds: () => intFromEnv("REFRESH_GRACE_SECONDS", 10),
  maxFailedLogins: () => intFromEnv("MAX_FAILED_LOGINS", 5),
  lockoutSeconds: () => intFromEnv("LOCKOUT_SECONDS", 15 * 60),
};

module.exports = { authConfig };
