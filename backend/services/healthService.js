const prisma = require("../utils/prisma");
const logger = require("../utils/logger");

const DEFAULT_TIMEOUT_MS = 2000;
const DEFAULT_CACHE_MS = 1000;
const REPEAT_LOG_EVERY_MS = 60 * 1000;

const intFromEnv = (name, fallback, min) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n >= min ? n : fallback;
};

// The route is open to anyone who can reach the API and runs a database query, so the work is bounded:
//  - requests that arrive together share ONE check (`inflight`), and its answer is reused for a second (`cached`);
//  - a query that has not answered is never joined by another one (`queryPending`), so a hung database cannot pile up connections;
//  - a failing database is logged when it starts failing and then once a minute, not once per probe.
let cached = null;
let inflight = null;
let queryPending = false;
let lastState = "up";
let lastWarnAt = 0;

const UP = Object.freeze({ ready: true, checks: Object.freeze({ database: "up" }) });
const DOWN = Object.freeze({ ready: false, checks: Object.freeze({ database: "down" }) });

// Only the error's code or class is logged, never its text, which can carry the database host and port.
function noteDown(reason) {
  const now = Date.now();
  if (lastState === "up" || now - lastWarnAt >= REPEAT_LOG_EVERY_MS) {
    logger.warn("Readiness check failed", { reason, ...(lastState === "down" ? { stillFailing: true } : {}) });
    lastWarnAt = now;
  }
  lastState = "down";
}

function noteUp() {
  if (lastState === "down") logger.info("Readiness check recovered");
  lastState = "up";
}

async function runCheck() {
  if (queryPending) {
    noteDown("PREVIOUS_QUERY_UNANSWERED");
    return DOWN;
  }
  queryPending = true;
  let timer;
  try {
    const query = (async () => prisma.$queryRaw`SELECT 1`)(); // an async wrapper turns a synchronous throw into a rejection too
    query.then(
      () => (queryPending = false),
      () => (queryPending = false),
    );
    const timedOut = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "TIMEOUT" })), intFromEnv("HEALTH_DB_TIMEOUT_MS", DEFAULT_TIMEOUT_MS, 1));
    });
    await Promise.race([query, timedOut]);
    noteUp();
    return UP;
  } catch (error) {
    noteDown(String(error.code || error.name || "ERROR").slice(0, 40));
    return DOWN;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the API can do its job: the database answers a trivial query within a time limit. Nothing else is checked on purpose. The AI, OCR and
 * X-ray services are optional (the pages say when one is down), so one of them being down must not make the whole system "not ready".
 * The answer never carries error text.
 * @returns {Promise<{ ready: boolean, checks: { database: "up" | "down" } }>}
 */
function checkReadiness() {
  const ttl = intFromEnv("HEALTH_CACHE_MS", DEFAULT_CACHE_MS, 0);
  if (cached && Date.now() - cached.at < ttl) return Promise.resolve(cached.result);
  if (inflight) return inflight;
  inflight = runCheck()
    .then((result) => {
      cached = { at: Date.now(), result };
      return result;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Clears the shared state. Tests only. */
function __resetForTests() {
  cached = null;
  inflight = null;
  queryPending = false;
  lastState = "up";
  lastWarnAt = 0;
}

module.exports = { checkReadiness, __resetForTests };
