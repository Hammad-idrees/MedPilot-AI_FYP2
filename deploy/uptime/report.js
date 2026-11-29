#!/usr/bin/env node
// Prints the uptime figure from the probe's log.
//
//   node report.js [--file /data/uptime.jsonl] [--days 7] [--from ISO] [--to ISO] [--interval-seconds 30] [--expect backend,frontend,proxy] [--json]
//
// --expect names the targets that must be in the log. Without it the targets found in the window are expected, so a target that was never logged at all
// cannot be noticed: name them when you know them. --interval-seconds is only a fallback for lines that carry no interval (the probe records its own).
//
// Exit code: 0 meets 99.5% (even if every unmonitored minute had been down), 1 does not meet it, 2 cannot say (not established, inconclusive or no data),
// 3 the report itself failed. A crash is never 1, because 1 means "does not meet".

const fs = require("node:fs");
const { summarise, parseLog, formatReport } = require("./lib");

const DAY_MS = 24 * 60 * 60 * 1000;
const EXIT = { meets: 0, fails: 1, inconclusive: 2, not_established: 2, no_data: 2 };

function argValue(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

function main(args) {
  const file = argValue(args, "--file") || process.env.PROBE_LOG || "/data/uptime.jsonl";
  if (!fs.existsSync(file)) {
    console.error(`No probe log at ${file}. Start the probe first (see docs/UPTIME.md).`);
    return 2;
  }
  const { samples, skipped } = parseLog(fs.readFileSync(file, "utf8"));
  const to = argValue(args, "--to") ? new Date(argValue(args, "--to")) : new Date();
  const days = Number(argValue(args, "--days") ?? 7);
  const from = argValue(args, "--from") ? new Date(argValue(args, "--from")) : new Date(to.getTime() - days * DAY_MS);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || !(from < to)) {
    console.error("The window is not valid: check --from, --to and --days.");
    return 2;
  }
  const intervalSeconds = Number(argValue(args, "--interval-seconds"));
  const intervalMs = intervalSeconds > 0 ? intervalSeconds * 1000 : 30000;
  const expect = argValue(args, "--expect");
  const expectedTargets = expect ? expect.split(",").map((t) => t.trim()).filter(Boolean) : undefined;

  const summary = summarise(samples, { from, to, intervalMs, expectedTargets });
  console.log(args.includes("--json") ? JSON.stringify({ ...summary, skippedLines: skipped }, null, 2) : formatReport(summary) + (skipped ? `\n(${skipped} damaged log lines were ignored)` : ""));
  return EXIT[summary.result];
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`The report failed (${error.code || error.name}). Nothing can be said about uptime from this run.`);
  process.exitCode = 3;
}
