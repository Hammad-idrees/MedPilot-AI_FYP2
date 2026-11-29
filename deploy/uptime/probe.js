#!/usr/bin/env node
// Uptime probe: every PROBE_INTERVAL_MS it asks each target for a healthy answer and appends one JSON line per target to a log file. No dependencies.
//
//   PROBE_URLS         name=url pairs, comma separated, e.g. backend=http://backend:5000/api/health/ready,frontend=http://frontend:8080/
//   PROBE_INTERVAL_MS  default 30000
//   PROBE_TIMEOUT_MS   default 5000 (a target that does not answer in time is down)
//   PROBE_LOG          default /data/uptime.jsonl
//
// A target is up when it answers with a 2xx status. Only a short reason is recorded for a failure ("timeout", "network", "status"), never the error text,
// so the log cannot leak host names or addresses. Run `node report.js` to turn the log into an uptime figure.

const fs = require("node:fs");
const path = require("node:path");

const NAME_PATTERN = /^[A-Za-z0-9_-]{1,30}$/;
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype"]);

// Error messages name the target's position or name only, never what was typed: a URL can carry credentials and these messages reach the container logs.
function parseTargets(text) {
  const parts = String(text ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error("PROBE_URLS needs at least one name=url pair");
  return parts.map((part, index) => {
    const at = part.indexOf("=");
    const name = at > 0 ? part.slice(0, at).trim() : "";
    const url = at > 0 ? part.slice(at + 1).trim() : "";
    if (!NAME_PATTERN.test(name) || !url) throw new Error(`Target ${index + 1} must be name=url, with a name of letters, digits, - or _ (up to 30)`);
    if (RESERVED_NAMES.has(name)) throw new Error(`Target name "${name}" is reserved: choose another`);
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`Target "${name}" is not a valid URL`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error(`Target "${name}": only http and https URLs are allowed`);
    return { name, url };
  });
}

async function probeOne({ name, url }, { fetchImpl, timeoutMs }) {
  const started = performance.now();
  let ok = false;
  let status = 0;
  let reason;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual", headers: { "user-agent": "medpilot-uptime-probe" } });
    status = res.status;
    ok = res.ok === true;
    if (!ok) reason = "status";
    res.body?.cancel?.().catch?.(() => {});
  } catch (error) {
    reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "network";
  }
  return { target: name, ok, status, ms: Math.round(performance.now() - started), ...(reason ? { reason } : {}) };
}

/** One cycle: all targets probed at the same time, one JSON line each, all with the same timestamp. */
async function runCycle(targets, { fetchImpl = fetch, now = () => new Date(), timeoutMs, intervalMs }) {
  const t = now().toISOString();
  const results = await Promise.all(targets.map((target) => probeOne(target, { fetchImpl, timeoutMs })));
  return results.map((r) => JSON.stringify({ t, ...r, iv: intervalMs }));
}

const intFromEnv = (name, fallback, min) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n >= min ? n : fallback;
};

/**
 * When to run the next cycle: on a fixed grid from the start, so a slow cycle does not drift the schedule. After a long stall (the host slept, the clock
 * jumped) the grid is resumed at the next point after now, instead of running every missed cycle back to back with near-identical timestamps.
 */
function scheduleNext({ startedAt, n, intervalMs, now }) {
  const next = Math.max(n, Math.ceil((now - startedAt) / intervalMs));
  return { n: next, delay: Math.max(0, startedAt + next * intervalMs - now) };
}

function main() {
  const targets = parseTargets(process.env.PROBE_URLS);
  const intervalMs = intFromEnv("PROBE_INTERVAL_MS", 30000, 1000);
  const timeoutMs = Math.min(intFromEnv("PROBE_TIMEOUT_MS", 5000, 100), intervalMs);
  const file = process.env.PROBE_LOG || "/data/uptime.jsonl";
  fs.mkdirSync(path.dirname(file), { recursive: true });

  console.log(`uptime probe: ${targets.map((t) => t.name).join(", ")} every ${intervalMs / 1000}s, log ${file}`);
  const startedAt = Date.now();
  let n = 0;
  const tick = async () => {
    try {
      const lines = await runCycle(targets, { timeoutMs, intervalMs });
      fs.appendFileSync(file, `${lines.join("\n")}\n`);
    } catch (error) {
      console.error(`uptime probe: could not record a cycle (${error.code || error.name || "error"})`); // the cycle is lost, and shows as unmonitored time
    }
    const next = scheduleNext({ startedAt, n: n + 1, intervalMs, now: Date.now() });
    n = next.n;
    setTimeout(tick, next.delay);
  };
  tick();
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
}

if (require.main === module) main();

module.exports = { parseTargets, runCycle, scheduleNext };
