const rateLimit = require("express-rate-limit");

const intFromEnv = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const tooMany = (message) => ({ message });

/** Build a limiter. Exported so tests can exercise it with small numbers. */
function createLimiter({ windowMs, max, message, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: tooMany(message),
    ...(keyGenerator ? { keyGenerator } : {}),
    // tests hammer the same routes from one address
    skip: () => process.env.NODE_ENV === "test" && process.env.RATE_LIMIT_IN_TEST !== "true",
  });
}

// Login attempts per address. The per-account lockout in authService covers distributed guessing.
const loginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: intFromEnv("LOGIN_RATE_LIMIT", 20),
  message: "Too many sign-in attempts. Try again in a few minutes.",
});

const refreshLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: intFromEnv("REFRESH_RATE_LIMIT", 60),
  message: "Too many requests. Try again in a few minutes.",
});

// Routes that call the AI services or heavy computation, limited per client address.
const aiLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: intFromEnv("AI_RATE_LIMIT", 30),
  message: "Too many requests to the AI services. Wait a moment and try again.",
});

// Blanket ceiling for everything else.
const apiLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: intFromEnv("API_RATE_LIMIT", 600),
  message: "Too many requests. Slow down and try again.",
});

module.exports = { createLimiter, loginLimiter, refreshLimiter, aiLimiter, apiLimiter };
