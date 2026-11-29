// Run with: node --test deploy/uptime        (no dependencies)
const test = require("node:test");
const assert = require("node:assert/strict");
const { summarise, parseLog, formatReport } = require("./lib");
const { parseTargets, runCycle } = require("./probe");

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.parse("2026-12-01T00:00:00Z");
const IV = 30 * SEC;

// One probe cycle = one line per target, all with the same `t`.
const cycle = (index, results, iv = IV) =>
  Object.entries(results).map(([target, ok]) => ({ t: new Date(START + index * iv).toISOString(), target, ok, status: ok ? 200 : 503, ms: ok ? 20 : 5000, iv }));

// `down` is a predicate on the cycle index
const series = (count, { down = () => false, targets = ["backend"], skip = () => false } = {}) =>
  Array.from({ length: count }, (_, i) => i)
    .filter((i) => !skip(i))
    .flatMap((i) => cycle(i, Object.fromEntries(targets.map((t) => [t, !down(i)]))));

const window = (ms) => ({ from: new Date(START), to: new Date(START + ms), intervalMs: IV });

test("a clean hour is 100% up with full coverage and counts as established", () => {
  const s = summarise(series(120), window(HOUR));
  assert.equal(s.uptimePercent, 100);
  assert.equal(s.coveragePercent, 100);
  assert.equal(s.established, true);
  assert.equal(s.outages.length, 0);
});

test("a 10-minute outage in an hour: 50/60 up, one outage of 10 minutes, does not meet 99.5%", () => {
  const s = summarise(series(120, { down: (i) => i >= 40 && i < 60 }), window(HOUR));
  assert.equal(Math.round(s.uptimePercent * 100) / 100, 83.33);
  assert.equal(s.outages.length, 1);
  assert.equal(s.outages[0].durationMs, 10 * MIN);
  assert.equal(s.outages[0].start, new Date(START + 40 * IV).toISOString());
  assert.equal(s.meetsTarget, false);
});

test("seven days: 99.5% allows 50.4 minutes of downtime, so 90 failed cycles (45 min) pass and 110 (55 min) fail", () => {
  const cycles = (7 * DAY) / IV;
  const pass = summarise(series(cycles, { down: (i) => i >= 1000 && i < 1090 }), window(7 * DAY));
  const fail = summarise(series(cycles, { down: (i) => i >= 1000 && i < 1110 }), window(7 * DAY));
  assert.equal(pass.allowedDowntimeMs, 7 * DAY * 0.005);
  assert.equal(pass.meetsTarget, true);
  assert.ok(pass.uptimePercent > 99.5 && pass.uptimePercent < 99.6);
  assert.equal(fail.meetsTarget, false);
  assert.ok(fail.uptimePercent < 99.5);
});

test("time when the probe was not running is NOT counted as up: it lowers coverage and the result is not established", () => {
  // 6 hours, probe missing for hours 2 to 4
  const s = summarise(series(720, { skip: (i) => i >= 240 && i < 480 }), window(6 * HOUR));
  assert.ok(s.coveragePercent > 66 && s.coveragePercent < 68, `coverage ${s.coveragePercent}`);
  assert.equal(s.uptimePercent, 100); // of the time that was watched
  assert.ok(s.uptimeIfGapsAreDownPercent < 68);
  assert.equal(s.established, false);
  assert.equal(s.meetsTarget, false);
  assert.ok(s.unmonitoredMs >= 2 * HOUR - 2 * MIN);
});

test("a gap in monitoring is reported as unmonitored, not as an outage", () => {
  const s = summarise(series(720, { skip: (i) => i >= 240 && i < 480 }), window(6 * HOUR));
  assert.equal(s.outages.length, 0);
  assert.equal(s.gaps.length, 1);
  assert.ok(s.gaps[0].durationMs >= 2 * HOUR - 2 * MIN);
});

test("the system is up only when every target is up: a down frontend with an up backend is an outage", () => {
  const s = summarise(series(120, { targets: ["backend", "frontend"], down: (i) => i >= 10 && i < 20 }), window(HOUR));
  assert.equal(s.outages.length, 1);
  assert.equal(s.uptimePercent, Math.round(((120 - 10) / 120) * 10000) / 100);
  assert.equal(Object.keys(s.targets).sort().join(), "backend,frontend");
});

test("per-target uptime tells which side failed", () => {
  const rows = series(120).map((r) => ({ ...r, target: "backend" }));
  const frontend = series(120, { down: (i) => i < 12 }).map((r) => ({ ...r, target: "frontend" }));
  const s = summarise([...rows, ...frontend], window(HOUR));
  assert.equal(s.targets.backend.uptimePercent, 100);
  assert.equal(s.targets.frontend.uptimePercent, 90);
  assert.deepEqual(s.outages[0].failedTargets, ["frontend"]);
});

test("separate outages are listed separately, longest first in `longestOutageMs`", () => {
  const s = summarise(series(240, { down: (i) => (i >= 10 && i < 14) || (i >= 100 && i < 130) }), window(2 * HOUR));
  assert.equal(s.outages.length, 2);
  assert.equal(s.longestOutageMs, 15 * MIN);
  assert.equal(s.outages[0].durationMs, 2 * MIN);
});

test("the last sample covers at most 1.5 intervals: a probe that stopped does not leave the system 'up' for the rest of the window", () => {
  const s = summarise(series(10), window(HOUR));
  assert.ok(s.coveragePercent < 10, `coverage ${s.coveragePercent}`);
  assert.equal(s.established, false);
});

test("an empty log is 'no data': nothing is claimed", () => {
  const s = summarise([], window(HOUR));
  assert.equal(s.uptimePercent, null);
  assert.equal(s.coveragePercent, 0);
  assert.equal(s.established, false);
  assert.equal(s.meetsTarget, false);
  assert.match(formatReport(s), /no data/i);
});

test("samples outside the window are ignored", () => {
  const before = series(10).map((r) => ({ ...r, t: new Date(Date.parse(r.t) - DAY).toISOString(), ok: false }));
  const s = summarise([...before, ...series(120)], window(HOUR));
  assert.equal(s.uptimePercent, 100);
});

test("latency percentiles are taken from successful probes only", () => {
  const rows = series(100).map((r, i) => ({ ...r, ms: i + 1 }));
  rows.push({ ...cycle(100, { backend: false })[0], ms: 99999 });
  const s = summarise(rows, window(HOUR));
  assert.equal(s.targets.backend.latencyMs.p50, 50);
  assert.equal(s.targets.backend.latencyMs.p95, 95);
});

test("the text report leads with the verdict and says what it cannot show", () => {
  const good = formatReport(summarise(series(120), window(HOUR)));
  assert.match(good, /Uptime: 100(\.0+)?%/);
  assert.match(good, /meets 99\.5%/i);
  const bad = formatReport(summarise(series(720, { skip: (i) => i >= 240 && i < 480 }), window(6 * HOUR)));
  assert.match(bad, /not established/i);
  assert.match(bad, /not running|unmonitored/i);
  assert.match(bad, /host.*(power|restart)|outside the probe/i);
});

test("parseLog reads JSON lines, skips damaged ones and says how many", () => {
  const text = [JSON.stringify(series(1)[0]), "not json", "", '{"t":"x"}', JSON.stringify(series(2)[1])].join("\n");
  const { samples, skipped } = parseLog(text);
  assert.equal(samples.length, 2);
  assert.equal(skipped, 2);
});

// ---------------------------------------------------------------- probe

test("parseTargets reads name=url pairs and refuses anything that is not http or https", () => {
  assert.deepEqual(parseTargets("backend=http://backend:5000/api/health/ready, frontend=http://frontend:8080/"), [
    { name: "backend", url: "http://backend:5000/api/health/ready" },
    { name: "frontend", url: "http://frontend:8080/" },
  ]);
  assert.throws(() => parseTargets("x=file:///etc/passwd"), /http/i);
  assert.throws(() => parseTargets("nonsense"), /name=url/i);
  assert.throws(() => parseTargets(""), /at least one/i);
});

test("a probe cycle records up, down on a bad status, and down on a network error, each with a short reason and no error text", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("up")) return { ok: true, status: 200 };
    if (url.includes("bad")) return { ok: false, status: 503 };
    throw new Error("connect ECONNREFUSED 10.0.0.5:5000 secret-host");
  };
  const lines = await runCycle(
    [
      { name: "a", url: "http://up/" },
      { name: "b", url: "http://bad/" },
      { name: "c", url: "http://gone/" },
    ],
    { fetchImpl, now: () => new Date("2026-12-01T00:00:00Z"), timeoutMs: 1000, intervalMs: 30000 },
  );
  const rows = lines.map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => [r.target, r.ok, r.status]), [["a", true, 200], ["b", false, 503], ["c", false, 0]]);
  assert.ok(rows.every((r) => r.t === "2026-12-01T00:00:00.000Z" && r.iv === 30000 && Number.isFinite(r.ms)));
  assert.equal(rows[2].reason, "network");
  assert.doesNotMatch(lines.join("\n"), /ECONNREFUSED|secret-host|10\.0\.0\.5/);
});

test("a target that does not answer in time is down with reason 'timeout'", async () => {
  const fetchImpl = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "TimeoutError" }))));
  // AbortSignal.timeout() does not keep the event loop alive, and this fake fetch holds no socket, so on some Node versions the test runner sees the
  // loop empty and cancels the test before the timeout fires. A real fetch keeps the process alive; here a timer does.
  const keepAlive = setTimeout(() => {}, 5000);
  try {
    const [line] = await runCycle([{ name: "slow", url: "http://slow/" }], { fetchImpl, now: () => new Date(), timeoutMs: 30, intervalMs: 1000 });
    const row = JSON.parse(line);
    assert.equal(row.ok, false);
    assert.equal(row.reason, "timeout");
  } finally {
    clearTimeout(keepAlive);
  }
});

test("targets are probed at the same time, so one slow target cannot delay the others", async () => {
  const started = [];
  const fetchImpl = async (url) => {
    started.push(url);
    await new Promise((r) => setTimeout(r, 50));
    return { ok: true, status: 200 };
  };
  const begin = Date.now();
  await runCycle([{ name: "a", url: "http://a/" }, { name: "b", url: "http://b/" }, { name: "c", url: "http://c/" }], { fetchImpl, now: () => new Date(), timeoutMs: 1000, intervalMs: 1000 });
  assert.equal(started.length, 3);
  assert.ok(Date.now() - begin < 140, "targets ran one after another");
});

// ---------------------------------------------------------------- the real programs, end to end

const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });

const runProbeFor = (env, ms) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, "probe.js")], { env: { ...process.env, ...env }, stdio: "ignore" });
    setTimeout(() => {
      child.kill();
      child.on("exit", resolve);
    }, ms);
  });

test("the probe program writes a log line per target per cycle, up when healthy", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uptime-"));
  const log = path.join(dir, "nested", "uptime.jsonl");
  const { server, url } = await listen((req, res) => res.writeHead(200).end("ok"));
  await runProbeFor({ PROBE_URLS: `web=${url}`, PROBE_INTERVAL_MS: "1000", PROBE_LOG: log }, 2600);
  server.close();
  const { samples, skipped } = parseLog(fs.readFileSync(log, "utf8"));
  assert.equal(skipped, 0);
  assert.ok(samples.length >= 3, `only ${samples.length} cycles`);
  assert.ok(samples.every((s) => s.ok === true && s.status === 200 && s.target === "web" && s.iv === 1000));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the probe program records a failing target as down with a short reason", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uptime-"));
  const log = path.join(dir, "uptime.jsonl");
  const { server, url } = await listen((req, res) => res.writeHead(503).end("db down: secret detail"));
  await runProbeFor({ PROBE_URLS: `web=${url}`, PROBE_INTERVAL_MS: "1000", PROBE_LOG: log }, 1600);
  server.close();
  const text = fs.readFileSync(log, "utf8");
  const { samples } = parseLog(text);
  assert.ok(samples.length >= 1);
  assert.ok(samples.every((s) => s.ok === false && s.status === 503 && s.reason === "status"));
  assert.doesNotMatch(text, /secret detail/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the probe program refuses to start on a bad target", () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, "probe.js")], { env: { ...process.env, PROBE_URLS: "x=ftp://host/" }, encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /http/i);
});

test("the report program: exit 0 when it meets 99.5%, 1 when it does not, 2 when it cannot say", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uptime-"));
  const write = (name, rows) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    return file;
  };
  const args = (file) => [path.join(__dirname, "report.js"), "--file", file, "--from", new Date(START).toISOString(), "--to", new Date(START + HOUR).toISOString()];
  const run = (file) => spawnSync(process.execPath, args(file), { encoding: "utf8" });

  const good = run(write("good.jsonl", series(120)));
  assert.equal(good.status, 0);
  assert.match(good.stdout, /Meets 99\.5%/);

  const bad = run(write("bad.jsonl", series(120, { down: (i) => i >= 40 && i < 60 })));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /Does not meet 99\.5%/);

  const partial = run(write("partial.jsonl", series(120, { skip: (i) => i > 30 })));
  assert.equal(partial.status, 2);
  assert.match(partial.stdout, /Not established/);

  const missing = spawnSync(process.execPath, [path.join(__dirname, "report.js"), "--file", path.join(dir, "nope.jsonl")], { encoding: "utf8" });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /No probe log/);

  const json = spawnSync(process.execPath, [...args(write("json.jsonl", series(120))), "--json"], { encoding: "utf8" });
  assert.equal(JSON.parse(json.stdout).meetsTarget, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
