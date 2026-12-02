// Fixes from the independent review of the uptime tool. Run with: node --test deploy/uptime/review.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { summarise, formatReport } = require("./lib");
const { parseTargets, scheduleNext } = require("./probe");

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.parse("2026-12-01T00:00:00Z");
const IV = 30 * SEC;

const row = (index, target, ok, iv = IV) => ({ t: new Date(START + index * IV).toISOString(), target, ok, status: ok ? 200 : 503, ms: 20, iv });
const series = (count, { targets = ["backend", "frontend"], down = () => false, skip = () => false, dropRow = () => false } = {}) =>
  Array.from({ length: count }, (_, i) => i)
    .filter((i) => !skip(i))
    .flatMap((i) => targets.map((t) => row(i, t, !down(i, t))).filter((r) => !dropRow(Number(i), r.target)));
const win = (ms, extra = {}) => ({ from: new Date(START), to: new Date(START + ms), intervalMs: IV, ...extra });

// ---------------------------------------------------------------- the verdict never overstates

test("98.1% coverage with every monitored cycle up is INCONCLUSIVE, not 'meets': the unmonitored time could have been down", () => {
  const cycles = (7 * DAY) / IV;
  const s = summarise(series(cycles, { skip: (i) => i >= 5000 && i < 5383 }), win(7 * DAY));
  assert.ok(s.coveragePercent > 98 && s.coveragePercent < 98.3, `coverage ${s.coveragePercent}`);
  assert.equal(s.uptimePercent, 100);
  assert.ok(s.uptimeIfGapsAreDownPercent < 99.5);
  assert.equal(s.established, true);
  assert.equal(s.result, "inconclusive");
  assert.equal(s.meetsTarget, false);
  assert.match(formatReport(s), /Inconclusive/);
  assert.doesNotMatch(formatReport(s), /Verdict: Meets/);
});

test("the result is one of meets, fails, inconclusive, not_established or no_data", () => {
  assert.equal(summarise(series(120), win(HOUR)).result, "meets");
  assert.equal(summarise(series(120, { down: (i) => i >= 40 && i < 60 }), win(HOUR)).result, "fails");
  assert.equal(summarise(series(120, { skip: (i) => i > 30 }), win(HOUR)).result, "not_established");
  assert.equal(summarise([], win(HOUR)).result, "no_data");
});

test("'meets' needs the worst case to meet 99.5% too", () => {
  const s = summarise(series(120), win(HOUR));
  assert.equal(s.result, "meets");
  assert.ok(s.uptimeIfGapsAreDownPercent >= 99.5);
});

test("a result just under a threshold is not printed as if it reached it", () => {
  // 97.99% coverage: the report must not say "covered only 98%"
  const total = 10000 * IV;
  const monitoredCycles = Math.floor(0.9799 * 10000);
  const s = summarise(series(monitoredCycles, { targets: ["backend"] }), { from: new Date(START), to: new Date(START + total), intervalMs: IV });
  assert.equal(s.result, "not_established");
  assert.doesNotMatch(formatReport(s), /covered only 98%/);
});

// ---------------------------------------------------------------- missing targets and duplicate lines

test("a cycle in which an expected target has no line is not counted as up", () => {
  // the backend's lines are lost for 30 of 120 cycles (a torn write): the log still looks healthy
  const s = summarise(series(120, { dropRow: (i, target) => target === "backend" && i < 30 }), win(HOUR));
  assert.ok(s.coveragePercent <= 75.5, `coverage ${s.coveragePercent}`);
  assert.equal(s.result, "not_established");
  assert.equal(s.incompleteCycles, 30);
});

test("expected targets can be given: a log that only ever has the backend is not enough when the frontend was expected too", () => {
  const s = summarise(series(120, { targets: ["backend"] }), win(HOUR, { expectedTargets: ["backend", "frontend"] }));
  assert.equal(s.coveragePercent, 0);
  assert.equal(s.result, "not_established");
});

test("duplicate lines for one target and cycle are ANDed: a failure cannot be hidden by a later success line", () => {
  const rows = series(120);
  rows.push({ ...row(10, "backend", false) }); // same t and target as an 'up' line already in the log
  const s = summarise(rows, win(HOUR));
  assert.equal(s.outages.length, 1);
  const reversed = summarise([row(10, "backend", false), ...series(120)], win(HOUR));
  assert.equal(reversed.outages.length, 1);
});

test("a target named __proto__ cannot be silently ignored", () => {
  assert.throws(() => parseTargets("__proto__=http://x/"), /reserved|name/i);
  const rows = [...series(120, { targets: ["backend"] }), ...series(120, { targets: ["__proto__"], down: () => true })];
  const s = summarise(rows, win(HOUR));
  assert.notEqual(s.result, "meets");
});

// ---------------------------------------------------------------- the interval cannot be talked up

test("a stray line with a huge interval does not hide a 40-minute hole", () => {
  const rows = series(240, { skip: (i) => i >= 20 && i < 100 }); // 40 minutes with no samples
  rows.push({ ...row(1, "backend", true), iv: 3600 * SEC });
  const s = summarise(rows, win(2 * HOUR));
  assert.ok(s.coveragePercent < 80, `coverage ${s.coveragePercent}`);
  assert.equal(s.result, "not_established");
});

test("the interval given to the report is only a fallback: it cannot lift the cap above what the log recorded", () => {
  const rows = series(240, { skip: (i) => i >= 20 && i < 100 });
  const s = summarise(rows, win(2 * HOUR, { intervalMs: 3600 * SEC }));
  assert.ok(s.coveragePercent < 80, `coverage ${s.coveragePercent}`);
  assert.equal(s.result, "not_established");
});

test("lines with no recorded interval use the fallback", () => {
  const rows = series(120).map(({ iv, ...r }) => r);
  assert.equal(summarise(rows, win(HOUR)).result, "meets");
});

// ---------------------------------------------------------------- the program on a long log

const REPORT = path.join(__dirname, "report.js");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "uptime-review-"));

test("a 30-day log of 172,800 lines is read without crashing", () => {
  const dir = tmp();
  const file = path.join(dir, "long.jsonl");
  const lines = [];
  const cycles = (30 * DAY) / IV;
  for (let i = 0; i < cycles; i += 1) for (const t of ["backend", "frontend"]) lines.push(JSON.stringify(row(i, t, true)));
  fs.writeFileSync(file, lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [REPORT, "--file", file, "--from", new Date(START).toISOString(), "--to", new Date(START + 30 * DAY).toISOString()], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Meets 99\.5%/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("an unexpected failure exits 3 with a message, never 1 (which means 'does not meet')", () => {
  const dir = tmp();
  const r = spawnSync(process.execPath, [REPORT, "--file", dir], { encoding: "utf8" }); // a folder, not a file
  assert.equal(r.status, 3);
  assert.match(r.stderr, /report failed/i);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("exit codes: 2 for inconclusive", () => {
  const dir = tmp();
  const file = path.join(dir, "inconclusive.jsonl");
  const cycles = (7 * DAY) / IV;
  fs.writeFileSync(file, series(cycles, { skip: (i) => i >= 5000 && i < 5383 }).map((r) => JSON.stringify(r)).join("\n") + "\n");
  const r = spawnSync(process.execPath, [REPORT, "--file", file, "--from", new Date(START).toISOString(), "--to", new Date(START + 7 * DAY).toISOString()], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /Inconclusive/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("--expect names the targets that must be in the log", () => {
  const dir = tmp();
  const file = path.join(dir, "one.jsonl");
  fs.writeFileSync(file, series(120, { targets: ["backend"] }).map((r) => JSON.stringify(r)).join("\n") + "\n");
  const base = [REPORT, "--file", file, "--from", new Date(START).toISOString(), "--to", new Date(START + HOUR).toISOString()];
  assert.equal(spawnSync(process.execPath, base, { encoding: "utf8" }).status, 0);
  assert.equal(spawnSync(process.execPath, [...base, "--expect", "backend,frontend"], { encoding: "utf8" }).status, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- the probe

test("after a long stall the schedule resumes on the grid instead of running a burst of back-to-back cycles", () => {
  const next = scheduleNext({ startedAt: 0, n: 3, intervalMs: 30000, now: 3_610_000 });
  assert.equal(next.n, 121);
  assert.equal(next.delay, 20_000);
  const onTime = scheduleNext({ startedAt: 0, n: 3, intervalMs: 30000, now: 85_000 });
  assert.equal(onTime.n, 3);
  assert.equal(onTime.delay, 5_000);
});

test("a bad target never echoes what was typed, so credentials in a URL cannot reach the container logs", () => {
  for (const bad of ["nonsense:secret-token", "x=ftp://user:secret-token@host/", "y=not a url secret-token"]) {
    try {
      parseTargets(bad);
      assert.fail("should have thrown");
    } catch (error) {
      assert.doesNotMatch(error.message, /secret-token/);
    }
  }
});

// ---------------------------------------------------------------- the compose defaults

const compose = fs.readFileSync(path.join(__dirname, "..", "..", "docker-compose.yml"), "utf8");
const probeBlock = compose.slice(compose.indexOf("  uptime-probe:"), compose.indexOf("\nvolumes:"));

test("the probe checks the path users take (through the frontend proxy), not only the backend and the static page", () => {
  assert.match(probeBlock, /backend=http:\/\/backend:5000\/api\/health\/ready/);
  assert.match(probeBlock, /frontend=http:\/\/frontend:8080\//);
  assert.match(probeBlock, /proxy=http:\/\/frontend:8080\/api\/health\/ready/);
});

test("the probe container has room to run the report on a month of log inside it", () => {
  const limit = probeBlock.match(/mem_limit:\s*(\d+)m/);
  assert.ok(limit && Number(limit[1]) >= 256, "mem_limit should be at least 256m");
});

test("every long-running service in the stack has a restart policy, including the TLS proxy and the backup", () => {
  for (const name of ["db", "backend", "frontend", "ai-engine", "uptime-probe", "tls-proxy", "backup"]) {
    const start = compose.indexOf(`\n  ${name}:`);
    assert.ok(start >= 0, `${name} not found`);
    const next = compose.slice(start + 1).search(/\n  [a-z-]+:\n/);
    const block = compose.slice(start, next === -1 ? undefined : start + 1 + next);
    assert.match(block, /restart: unless-stopped/, `${name} has no restart policy`);
  }
});
