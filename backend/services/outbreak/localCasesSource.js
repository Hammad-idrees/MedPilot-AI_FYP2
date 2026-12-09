// MedPilot's own recent diagnoses, checked for unusual rises with the CDC's Early Aberration Reporting System (EARS)
// C1, C2 and C3 methods (Hutwagner et al., 2003), which public-health departments use for daily syndromic surveillance.
// Counts only; no patient detail leaves this function.
// The clinic is in one city (OUTBREAK_DEFAULT_CITY), so its saved reports count for that city.
//
//   C1  today against the mean and SD of the 7 days before                     alarm when > 3
//   C2  the same with a 2-day gap (days t-9..t-3), so a slow rise is not hidden alarm when > 3
//   C3  sum of the C2 excesses over 1 for the last 3 days (a sustained rise)    alarm when > 2
// A clinic's daily counts are small, so the SD has a floor (0.5) and an alarm needs at least 3 cases in the last 7 days.
// The methods run daily; any alarm in the last 3 days counts (the radar refreshes once a day).
const prisma = require("../../utils/prisma");
const { matchOutbreakDisease } = require("./diseases");

const DAY = 86400000;
const HISTORY_DAYS = 35;
const SD_FLOOR = 0.5;
const THRESHOLD = { c1: 3, c2: 3, c3: 2 };
const MIN_RECENT = { medium: 3, high: 5 };

function topDisease(differentialsJson) {
  try {
    const list = JSON.parse(differentialsJson || "[]");
    const first = Array.isArray(list) ? list[0] : null;
    if (!first) return null;
    const text = typeof first === "string" ? first : first.disease || first.condition || first.name || first.label || "";
    return matchOutbreakDisease(text);
  } catch {
    return null;
  }
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
};
const round = (x) => Math.round(x * 100) / 100;

function cStat(daily, t, lag) {
  const base = daily.slice(t - lag - 7 + 1, t - lag + 1);
  if (base.length < 7) return null;
  return (daily[t] - mean(base)) / Math.max(sd(base), SD_FLOOR);
}

/**
 * EARS C1/C2/C3 on a daily series (oldest first, today last). Returns today's values and the days (0 = today, 1 =
 * yesterday, 2) with an alarm, and the strongest values over those last 3 days.
 */
function earsDetect(daily) {
  const n = daily.length;
  const c1At = (t) => cStat(daily, t, 1); // baseline t-7..t-1
  const c2At = (t) => cStat(daily, t, 3); // baseline t-9..t-3
  const c3At = (t) => {
    const parts = [t - 2, t - 1, t].map((i) => c2At(i));
    if (parts.some((p) => p == null)) return null;
    return parts.reduce((a, p) => a + Math.max(0, p - 1), 0);
  };
  const days = [];
  for (let back = 0; back < 3; back += 1) {
    const t = n - 1 - back;
    const v = { c1: c1At(t), c2: c2At(t), c3: c3At(t) };
    const alarms = Object.keys(THRESHOLD).filter((k) => v[k] != null && v[k] > THRESHOLD[k]);
    days.push({ back, ...v, alarms });
  }
  const best = (k) => Math.max(...days.map((d) => (d[k] == null ? -Infinity : d[k])));
  const alarms = [...new Set(days.flatMap((d) => d.alarms))];
  return {
    c1: round(best("c1")), c2: round(best("c2")), c3: round(best("c3")),
    alarms, alarmDays: days.filter((d) => d.alarms.length).map((d) => d.back),
  };
}

/** { disease: { recent, baselineWeekly, daily, ears } } for the outbreak diseases seen in the last 5 weeks. */
async function countLocalCases({ db = prisma, now = new Date() } = {}) {
  const since = new Date(now.getTime() - HISTORY_DAYS * DAY);
  const rows = await db.diagnosisReport.findMany({ where: { createdAt: { gte: since } }, select: { differentials: true, createdAt: true } });
  const series = {};
  for (const row of rows) {
    const disease = topDisease(row.differentials);
    if (!disease) continue;
    const back = Math.floor((now.getTime() - new Date(row.createdAt).getTime()) / DAY);
    if (back < 0 || back >= HISTORY_DAYS) continue;
    const daily = (series[disease] ||= new Array(HISTORY_DAYS).fill(0));
    daily[HISTORY_DAYS - 1 - back] += 1; // oldest first, today last
  }
  return Object.fromEntries(
    Object.entries(series).map(([d, daily]) => {
      const recent = daily.slice(-7).reduce((a, b) => a + b, 0);
      const before = daily.slice(-35, -7).reduce((a, b) => a + b, 0);
      return [d, { recent, baselineWeekly: Math.round((before / 4) * 10) / 10, daily: daily.slice(-28), ears: earsDetect(daily) }];
    }),
  );
}

/**
 * "high" | "medium" | null. With a daily series: an EARS alarm in the last 3 days and at least 3 cases this week is
 * MEDIUM; two of the three methods alarming with at least 5 cases is HIGH. Without one (older snapshots): this week
 * against the usual week.
 */
function localLevel(c) {
  if (c?.ears) {
    const { alarms } = c.ears;
    if (alarms.length >= 2 && c.recent >= MIN_RECENT.high) return "high";
    if (alarms.length >= 1 && c.recent >= MIN_RECENT.medium) return "medium";
    return null;
  }
  const base = Math.max(c.baselineWeekly, 1);
  if (c.recent >= 5 && c.recent >= 3 * base) return "high";
  if (c.recent >= 3 && c.recent >= 2 * base) return "medium";
  return null;
}

/** One line for the radar, saying which EARS methods alarmed. */
function localText(c) {
  const base = `${c.recent} MedPilot diagnoses in the last 7 days (usual: ${c.baselineWeekly} a week)`;
  if (!c.ears) return base;
  return c.ears.alarms.length
    ? `${base}; CDC EARS alarm: ${c.ears.alarms.map((a) => a.toUpperCase()).join(", ")}`
    : `${base}; no CDC EARS alarm`;
}

module.exports = { countLocalCases, localLevel, localText, earsDetect, topDisease, THRESHOLD };
