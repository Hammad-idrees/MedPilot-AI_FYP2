// Turns the probe's log into an uptime figure. Pure functions, no I/O.
//
// What the figure means, and what it refuses to claim:
//  - The probe writes one line per target every interval. Each cycle covers the time until the next cycle, but at most 1.5 intervals.
//  - Time with no cycle (the probe was not running, or the whole host was off) is UNMONITORED. It is never counted as up and never as an outage: it
//    lowers `coveragePercent`. A cycle in which an expected target has no line (a lost or damaged line) is unmonitored too.
//  - The system is up in a cycle only when EVERY target answered. `uptimePercent` is up time as a share of monitored time; the worst case, in which
//    every unmonitored minute was an outage, is `uptimeIfGapsAreDownPercent`.
//  - `result` is the only verdict, and it can only be "meets" when even the worst case meets the target:
//      no_data          nothing in the window
//      not_established  less than 98% of the window was monitored
//      fails            the monitored time already misses the target
//      inconclusive     the monitored time meets it, but the unmonitored time could have pushed it under
//      meets            even if every unmonitored minute had been an outage, it meets the target
//  - The interval comes from the log (each line records the interval it was written with). The interval passed in is only a fallback for lines that
//    carry none, and it can never raise the allowed gap above what the log recorded.

const TARGET_PERCENT = 99.5;
const MIN_COVERAGE_PERCENT = 98;
const GAP_FACTOR = 1.5;

const round2 = (n) => Math.round(n * 100) / 100;
const iso = (ms) => new Date(ms).toISOString();

/** Nearest-rank percentile of an ascending list. */
const percentile = (sorted, p) => (sorted.length === 0 ? null : sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]);

/** @returns {{ samples: object[], skipped: number }} blank lines are ignored; damaged or incomplete lines are counted in `skipped`. */
function parseLog(text) {
  const samples = [];
  let skipped = 0;
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (typeof row.target === "string" && typeof row.ok === "boolean" && Number.isFinite(Date.parse(row.t))) samples.push(row);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  return { samples, skipped };
}

// One cycle per distinct timestamp, in time order. Targets are keys of a prototype-less object so no target name can collide with a built-in.
// If a target has more than one line in a cycle they are ANDed: a later success line cannot hide a failure.
function toCycles(samples, fromMs, toMs) {
  const byTime = new Map();
  for (const s of samples) {
    const time = Date.parse(s.t);
    if (time < fromMs || time >= toMs) continue;
    const cycle = byTime.get(time) ?? { time, results: Object.create(null), ms: Object.create(null), iv: undefined };
    cycle.results[s.target] = (s.target in cycle.results ? cycle.results[s.target] : true) && s.ok;
    if (s.ok && Number.isFinite(s.ms)) (cycle.ms[s.target] ??= []).push(s.ms);
    const iv = Number(s.iv);
    if (iv > 0) cycle.iv = cycle.iv === undefined ? iv : Math.min(cycle.iv, iv);
    byTime.set(time, cycle);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

// The interval that most cycles were written with. A stray line with a different value cannot change it.
function modalInterval(cycles) {
  const counts = new Map();
  for (const c of cycles) if (c.iv) counts.set(c.iv, (counts.get(c.iv) ?? 0) + 1);
  let best = null;
  for (const [iv, n] of counts) if (best === null || n > best.n || (n === best.n && iv < best.iv)) best = { iv, n };
  return best?.iv ?? null;
}

function summarise(samples, { from, to, intervalMs, expectedTargets, targetPercent = TARGET_PERCENT }) {
  const fromMs = from.getTime();
  const toMs = to.getTime();
  const total = toMs - fromMs;
  const all = toCycles(samples, fromMs, toMs);

  const expected = expectedTargets ? [...expectedTargets] : [...new Set(all.flatMap((c) => Object.keys(c.results)))];
  const complete = all.filter((c) => expected.every((t) => t in c.results));
  const incompleteCycles = all.length - complete.length;

  const baseInterval = modalInterval(all) ?? intervalMs;
  const capOf = (c) => GAP_FACTOR * Math.min(c.iv ?? baseInterval, baseInterval);

  // how long each complete cycle speaks for
  const spans = complete.map((c, i) => {
    const next = complete[i + 1]?.time ?? toMs;
    return { ...c, cap: capOf(c), covered: Math.min(next - c.time, capOf(c)), isUp: Object.values(c.results).every(Boolean) };
  });

  const monitored = spans.reduce((a, c) => a + c.covered, 0);
  const upMs = spans.reduce((a, c) => a + (c.isUp ? c.covered : 0), 0);

  const gaps = findGaps(spans, fromMs, toMs, baseInterval);
  const outages = findOutages(spans);
  const coverage = total > 0 ? Math.min(100, (monitored / total) * 100) : 0;
  const uptime = monitored > 0 ? (upMs / monitored) * 100 : null;
  const worstCase = total > 0 ? (upMs / total) * 100 : null;
  const established = spans.length > 0 && coverage >= MIN_COVERAGE_PERCENT;

  let result;
  if (all.length === 0) result = "no_data";
  else if (!established) result = "not_established";
  else if (uptime < targetPercent) result = "fails";
  else if (worstCase >= targetPercent) result = "meets";
  else result = "inconclusive";

  return {
    window: { from: iso(fromMs), to: iso(toMs), totalMs: total },
    targetPercent,
    expectedTargets: expected.sort(),
    cycles: all.length,
    incompleteCycles,
    uptimePercent: uptime === null ? null : round2(uptime),
    uptimeExactPercent: uptime,
    uptimeIfGapsAreDownPercent: worstCase === null ? null : round2(worstCase),
    coveragePercent: round2(coverage),
    coverageExactPercent: coverage,
    established,
    result,
    meetsTarget: result === "meets",
    allowedDowntimeMs: Math.round((total * (100 - targetPercent)) / 100),
    downtimeMs: monitored - upMs,
    unmonitoredMs: Math.max(0, total - monitored),
    outages,
    longestOutageMs: outages.reduce((m, o) => Math.max(m, o.durationMs), 0),
    gaps,
    targets: perTarget(spans),
  };
}

function findGaps(spans, fromMs, toMs, intervalMs) {
  const gaps = [];
  const add = (start, end) => {
    if (end - start >= intervalMs) gaps.push({ start: iso(start), end: iso(end), durationMs: end - start });
  };
  if (spans.length === 0) {
    add(fromMs, toMs);
    return gaps;
  }
  add(fromMs, spans[0].time);
  spans.forEach((c, i) => add(c.time + c.covered, spans[i + 1]?.time ?? toMs));
  return gaps;
}

// Consecutive down cycles (no monitoring gap between them) are one outage.
function findOutages(spans) {
  const outages = [];
  let open = null;
  spans.forEach((c, i) => {
    const continues = open && c.time - spans[i - 1].time <= spans[i - 1].cap;
    if (c.isUp) {
      open = null;
      return;
    }
    if (!continues) {
      open = { start: iso(c.time), durationMs: 0, failedTargets: new Set() };
      outages.push(open);
    }
    open.durationMs += c.covered;
    Object.entries(c.results).filter(([, ok]) => !ok).forEach(([t]) => open.failedTargets.add(t));
  });
  return outages.map((o) => ({ ...o, failedTargets: [...o.failedTargets].sort() }));
}

function perTarget(spans) {
  const names = [...new Set(spans.flatMap((c) => Object.keys(c.results)))].sort();
  return Object.fromEntries(
    names.map((name) => {
      const own = spans.filter((c) => name in c.results);
      const monitored = own.reduce((a, c) => a + c.covered, 0);
      const up = own.reduce((a, c) => a + (c.results[name] ? c.covered : 0), 0);
      const latencies = own.flatMap((c) => c.ms[name] ?? []).sort((a, b) => a - b);
      return [
        name,
        {
          uptimePercent: monitored > 0 ? round2((up / monitored) * 100) : null,
          failedCycles: own.filter((c) => !c.results[name]).length,
          latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
        },
      ];
    }),
  );
}

// ---------------------------------------------------------------- text report

const minutes = (ms) => (ms >= 60 * 60 * 1000 ? `${round2(ms / 3600000)} h` : `${round2(ms / 60000)} min`);
const pct = (n) => (n === null ? "n/a" : `${n.toFixed(3)}%`);

function verdict(s) {
  const t = s.targetPercent;
  switch (s.result) {
    case "no_data":
      return "No data: the probe log has no samples in this window, so nothing can be said about uptime.";
    case "not_established": {
      const missing = s.incompleteCycles > 0 ? ` ${s.incompleteCycles} cycles had no line for an expected target and count as unmonitored.` : "";
      return `Not established: the probe covered only ${pct(s.coverageExactPercent)} of the window (at least ${MIN_COVERAGE_PERCENT}% is needed), so the uptime figure below describes only the monitored time.${missing}`;
    }
    case "fails":
      return `Does not meet ${t}%: downtime was ${minutes(s.downtimeMs)}, the allowance is ${minutes(s.allowedDowntimeMs)}.`;
    case "inconclusive":
      return `Inconclusive: every monitored minute meets ${t}%, but ${minutes(s.unmonitoredMs)} was unmonitored, and if that time was down the figure is ${pct(s.uptimeIfGapsAreDownPercent)}. It meets ${t}% only if the unmonitored time was up.`;
    default:
      return `Meets ${t}%, even if every unmonitored minute had been down.`;
  }
}

function formatReport(s) {
  const lines = [`Window: ${s.window.from} to ${s.window.to} (${minutes(s.window.totalMs)})`, `Verdict: ${verdict(s)}`];
  if (s.cycles > 0) {
    lines.push(
      `Uptime: ${pct(s.uptimeExactPercent)} of monitored time (worst case, if every unmonitored minute was down: ${pct(s.uptimeIfGapsAreDownPercent)})`,
      `Coverage: ${pct(s.coverageExactPercent)} of the window was monitored (${s.cycles} probe cycles); unmonitored: ${minutes(s.unmonitoredMs)}`,
      `Downtime seen: ${minutes(s.downtimeMs)}; allowance at ${s.targetPercent}%: ${minutes(s.allowedDowntimeMs)}; longest outage: ${minutes(s.longestOutageMs)}`,
      `Targets expected: ${s.expectedTargets.join(", ")}`,
    );
    for (const [name, t] of Object.entries(s.targets)) {
      lines.push(`  ${name}: ${t.uptimePercent}% up, ${t.failedCycles} failed cycles, response p50 ${t.latencyMs.p50} ms, p95 ${t.latencyMs.p95} ms`);
    }
    if (s.outages.length) {
      lines.push(`Outages (${s.outages.length}):`, ...s.outages.slice(0, 10).map((o) => `  ${o.start}  ${minutes(o.durationMs)}  failed: ${o.failedTargets.join(", ")}`));
    }
    if (s.gaps.length) {
      lines.push(`Unmonitored gaps (${s.gaps.length}), probe not running:`, ...s.gaps.slice(0, 10).map((g) => `  ${g.start} to ${g.end}  ${minutes(g.durationMs)}`));
    }
  }
  lines.push(
    "Limits: the probe sees what answers on the network from where it runs. A host power cut or restart, or anything outside the probe's view, appears as unmonitored time, not as downtime.",
  );
  return lines.join("\n");
}

module.exports = { summarise, parseLog, formatReport, TARGET_PERCENT, MIN_COVERAGE_PERCENT };
