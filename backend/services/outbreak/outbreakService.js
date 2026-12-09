// The disease radar: what is spreading in a city right now, from four sources, refreshed once a day.
//
//   WHO API         official outbreak alerts naming Pakistan                         (direct API)
//   Claude          NIH Pakistan's weekly report + trusted local news, quotes checked  (web search / web fetch)
//   Weather         rain and heat over 14 days -> dengue / malaria risk               (direct API)
//   Air quality     PM2.5 over 7 days -> pneumonia / bronchitis risk (smog)           (direct API)
//   Local cases     MedPilot's own saved diagnoses, CDC EARS C1/C2/C3 alarms           (our database)
//
// Each source gives a level per disease; they are combined into one level and one factor that the diagnosis applies
// (engine: diagnosis_v2/outbreak.py limits it again to 1-2.5 and to communicable diseases):
//   HIGH    a high signal confirmed by a second source              -> odds x2.0
//   MEDIUM  any single high or medium signal                        -> odds x1.5
//   LOW     only weak signals (shown for information, not applied)  -> x1.0
// Refresh: the free sources (WHO, weather, local cases) refresh automatically once a day; Claude (paid) runs only when a
// doctor presses "Refresh now", at most once per city every 12 hours, and its result is reused for 7 days.
// Claude is never called automatically (not on server start, not by the daily refresh, not by a diagnosis).
// Weather and air quality alone can reach MEDIUM at most (they are risk, not cases). A failed source is skipped and shown as failed.
// The factors are expert-set, like the season factors, and not learned from data.
const prisma = require("../../utils/prisma");
const logger = require("../../utils/logger");
const { CITIES, cityKey, defaultCity } = require("./cities");
const { label } = require("./diseases");
const { fetchWho, WHO_URL } = require("./whoSource");
const { fetchWeather } = require("./weatherSource");
const { fetchAirQuality } = require("./airQualitySource");
const { countLocalCases, localLevel, localText } = require("./localCasesSource");
const { fetchClaudeSignals, TRUSTED_DOMAINS } = require("./claudeSource");

const HOUR = 3600000;
const REFRESH_AFTER_MS = 24 * HOUR;   // a snapshot is refreshed once a day
const USE_FOR_MS = 72 * HOUR;          // the diagnosis uses a snapshot for up to 3 days, then ignores it
const FACTORS = { high: 2.0, medium: 1.5, low: 1.0 };
const POINTS = { high: 3, medium: 2, low: 1 };

const CLAUDE_REUSE_MS = 7 * 24 * HOUR; // an automatic refresh reuses the last Claude result for up to 7 days

const radarEnabled = () => String(process.env.OUTBREAK_RADAR || "1").trim() !== "0";
const claudeEnabled = () => String(process.env.OUTBREAK_CLAUDE || "1").trim() !== "0" && Boolean(process.env.ANTHROPIC_API_KEY) && process.env.NODE_ENV !== "test";

/** Combines the sources' evidence into one level and factor per disease. */
function combine({ who = [], claude = [], weather = null, air = null, local = {} }) {
  const evidence = {};
  const add = (disease, item) => (evidence[disease] ||= []).push(item);

  for (const w of who) {
    add(w.disease, { source: "who", level: w.scope === "pakistan" ? "high" : "low", text: w.title, date: w.date, url: w.url });
  }
  for (const s of claude) {
    add(s.disease, {
      source: s.site === "nih.org.pk" ? "nih" : "news", level: s.level, text: s.summary, quote: s.quote,
      quoteVerified: s.quoteVerified, cases: s.cases, period: s.period, date: s.date, url: s.url, site: s.site,
    });
  }
  if (weather?.risk && weather.risk !== "low") {
    for (const d of weather.diseases) {
      add(d, { source: "weather", level: weather.risk === "high" ? "medium" : "low",
        text: `${weather.rainMm} mm rain, mean ${weather.meanTempC} °C over the last ${weather.days} days: mosquito breeding risk ${weather.risk}` });
    }
  }
  if (air?.risk && air.risk !== "low") {
    for (const d of air.diseases) {
      add(d, { source: "air", level: air.risk === "high" ? "medium" : "low",
        text: `PM2.5 ${air.pm25Mean} ug/m3 on average over the last ${air.days} days (WHO guideline 15): smog, respiratory risk ${air.risk}` });
    }
  }
  for (const [d, c] of Object.entries(local)) {
    const level = localLevel(c);
    if (level) add(d, { source: "local", level, text: localText(c) });
  }

  const diseases = Object.entries(evidence).map(([disease, items]) => {
    const best = Math.max(...items.map((i) => POINTS[i.level] || 0));
    // distinct sources with at least a medium signal (NIH and news count separately; they are independent reports)
    const strong = new Set(items.filter((i) => (POINTS[i.level] || 0) >= 2).map((i) => i.source));
    const level = best >= 3 && strong.size >= 2 ? "high" : best >= 2 ? "medium" : "low";
    return { disease, label: label(disease), level, factor: FACTORS[level], sources: items };
  });
  diseases.sort((a, b) => b.factor - a.factor || POINTS[b.level] - POINTS[a.level]);
  return diseases;
}

async function runSource(name, fn) {
  try {
    const value = await fn();
    return { name, ok: true, value };
  } catch (error) {
    logger.warn("outbreak: source failed", { source: name, message: error.message });
    return { name, ok: false, error: String(error.message || error).slice(0, 300) };
  }
}

const refreshing = new Map();

const CLAUDE_MIN_INTERVAL_MS = 12 * HOUR; // a doctor's refresh runs Claude at most once per city every 12 hours

/** Whether a refresh may call Claude now: not more than once per city every 12 hours (it is paid per run). */
async function claudeAllowedNow(key, db = prisma) {
  if (!claudeEnabled()) return { allowed: false, reason: "Claude web search is switched off" };
  const rows = await db.outbreakSnapshot.findMany({
    where: { city: key, createdAt: { gte: new Date(Date.now() - CLAUDE_MIN_INTERVAL_MS) } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const lastRun = rows.find((r) => r.sources?.claude?.ok && !r.sources.claude.reusedFrom);
  if (!lastRun) return { allowed: true };
  const next = new Date(new Date(lastRun.createdAt).getTime() + CLAUDE_MIN_INTERVAL_MS);
  return { allowed: false, lastRun: lastRun.createdAt, nextAllowed: next, reason: "Claude searched for this city less than 12 hours ago; the free sources were refreshed" };
}

/** The last Claude result for the city (up to 7 days old), for refreshes that do not call Claude. */
async function lastClaudeResult(key, db) {
  const rows = await db.outbreakSnapshot.findMany({
    where: { city: key, createdAt: { gte: new Date(Date.now() - CLAUDE_REUSE_MS) } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const row = rows.find((r) => r.sources?.claude?.ok && Array.isArray(r.sources.claude.signals) && !r.sources.claude.reusedFrom);
  if (!row) return null;
  const c = row.sources.claude;
  return {
    signals: c.signals, rejected: c.rejected || [], nihReport: c.nihReport || null, model: c.model,
    trail: c.trail || null, searches: c.searches ?? null, reusedFrom: row.createdAt,
  };
}

/**
 * Gathers the sources for the city now and stores a snapshot. `withClaude` (a doctor's "Refresh now") calls Claude web
 * search; every other refresh (daily, background) reuses the last Claude result and never calls Claude.
 */
async function refreshCity(key, deps = {}, { withClaude = false } = {}) {
  const city = CITIES[key];
  if (!city) throw new Error(`Unknown city: ${key}`);
  if (refreshing.has(key)) return refreshing.get(key);
  const job = (async () => {
    const db = deps.db || prisma;
    const isClinicCity = key === defaultCity();
    const claudeJob = () => {
      if (!deps.fetchClaudeSignals && !claudeEnabled()) {
        return Promise.resolve({ name: "claude", ok: false, error: "Claude web search is switched off (OUTBREAK_CLAUDE=0 or no ANTHROPIC_API_KEY)" });
      }
      if (withClaude) return runSource("claude", () => (deps.fetchClaudeSignals || fetchClaudeSignals)(city));
      return lastClaudeResult(key, db).then(
        (last) => (last ? { name: "claude", ok: true, value: last } : { name: "claude", ok: false, error: "Not run yet: a doctor can press Refresh now (Claude web search is billed per run)" }),
        (error) => ({ name: "claude", ok: false, error: error.message }),
      );
    };
    const [who, weather, air, local, claude] = await Promise.all([
      runSource("who", () => (deps.fetchWho || fetchWho)()),
      runSource("weather", () => (deps.fetchWeather || fetchWeather)(city)),
      runSource("air", () => (deps.fetchAirQuality || fetchAirQuality)(city)),
      isClinicCity ? runSource("local", () => (deps.countLocalCases || countLocalCases)()) : Promise.resolve({ name: "local", ok: false, error: "MedPilot's own cases count for the clinic's city only" }),
      claudeJob(),
    ]);
    const diseases = combine({
      who: who.ok ? who.value : [],
      claude: claude.ok ? claude.value.signals : [],
      weather: weather.ok ? weather.value : null,
      air: air.ok ? air.value : null,
      local: local.ok ? local.value : {},
    });
    // what each source checked and returned, so the radar page can show where every piece of information came from
    const sources = {
      who: who.ok
        ? { ok: true, items: who.value.length, alerts: who.value, api: WHO_URL, windowDays: 90 }
        : { ok: false, error: who.error, api: WHO_URL },
      claude: claude.ok
        ? {
            ok: true, items: claude.value.signals.length, signals: claude.value.signals, rejected: claude.value.rejected,
            nihReport: claude.value.nihReport, model: claude.value.model, trail: claude.value.trail || null,
            searches: claude.value.searches ?? null, trustedSites: TRUSTED_DOMAINS,
            ...(claude.value.reusedFrom ? { reusedFrom: claude.value.reusedFrom } : {}),
          }
        : { ok: false, error: claude.error, trustedSites: TRUSTED_DOMAINS },
      weather: weather.ok ? { ok: true, ...weather.value } : { ok: false, error: weather.error },
      air: air.ok ? { ok: true, ...air.value } : { ok: false, error: air.error },
      local: local.ok
        ? { ok: true, diseases: Object.keys(local.value).length, counts: local.value }
        : { ok: false, error: local.error },
    };
    const snapshot = await db.outbreakSnapshot.create({ data: { city: key, data: { diseases }, sources } });
    logger.info("outbreak: radar refreshed", { city: key, diseases: diseases.map((d) => `${d.disease}:${d.level}`) });
    return snapshot;
  })().finally(() => refreshing.delete(key));
  refreshing.set(key, job);
  return job;
}

async function latestSnapshot(key, db = prisma) {
  return db.outbreakSnapshot.findFirst({ where: { city: key }, orderBy: { createdAt: "desc" } });
}

/** The radar for a city, for the page. Starts a refresh in the background when the snapshot is a day old. */
async function getRadar(value, { db = prisma } = {}) {
  const key = cityKey(value) || defaultCity();
  const snapshot = await latestSnapshot(key, db);
  const age = snapshot ? Date.now() - new Date(snapshot.createdAt).getTime() : Infinity;
  if (radarEnabled() && age > REFRESH_AFTER_MS && !refreshing.has(key)) {
    refreshCity(key).catch((e) => logger.warn("outbreak: background refresh failed", { city: key, message: e.message }));
  }
  return {
    city: { key, name: CITIES[key].name, province: CITIES[key].province },
    enabled: radarEnabled(),
    refreshing: refreshing.has(key),
    updatedAt: snapshot?.createdAt ?? null,
    stale: age > USE_FOR_MS,
    diseases: snapshot?.data?.diseases ?? [],
    sources: snapshot?.sources ?? null,
  };
}

const LEVEL_POINTS = { high: 3, medium: 2, low: 1 };

/**
 * The city's radar day by day (the last snapshot of each day) for the trend chart, with a trend per disease: the mean
 * level of the last 7 days against the 7 days before (rising / falling / stable).
 */
async function getHistory(value, { db = prisma, days = 42, now = new Date() } = {}) {
  const key = cityKey(value) || defaultCity();
  const since = new Date(now.getTime() - days * 24 * HOUR);
  const rows = await db.outbreakSnapshot.findMany({
    where: { city: key, createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true, data: true },
  });
  const dayKey = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const byDay = new Map();
  for (const r of rows) byDay.set(dayKey(r.createdAt), r); // the last snapshot of the day wins
  const dates = [];
  for (let i = days - 1; i >= 0; i -= 1) dates.push(dayKey(new Date(now.getTime() - i * 24 * HOUR)));
  const labels = {};
  const timeline = dates.map((date) => {
    const r = byDay.get(date);
    const levels = {};
    for (const d of r?.data?.diseases || []) {
      levels[d.disease] = d.level;
      labels[d.disease] = d.label;
    }
    return { date, hasData: Boolean(r), levels };
  });
  const score = (part, disease) => {
    const withData = part.filter((t) => t.hasData);
    if (!withData.length) return null;
    return withData.reduce((a, t) => a + (LEVEL_POINTS[t.levels[disease]] || 0), 0) / withData.length;
  };
  const last7 = timeline.slice(-7);
  const prev7 = timeline.slice(-14, -7);
  const diseases = Object.keys(labels).map((disease) => {
    const now7 = score(last7, disease);
    const before7 = score(prev7, disease);
    const trend = now7 == null || before7 == null ? "new" : now7 - before7 >= 0.5 ? "rising" : before7 - now7 >= 0.5 ? "falling" : "stable";
    return { disease, label: labels[disease], trend, current: timeline[timeline.length - 1]?.levels[disease] || null };
  });
  diseases.sort((a, b) => (LEVEL_POINTS[b.current] || 0) - (LEVEL_POINTS[a.current] || 0) || a.label.localeCompare(b.label));
  return { city: { key, name: CITIES[key].name }, days, timeline, diseases, daysWithData: timeline.filter((t) => t.hasData).length };
}

/** What the diagnosis sends to the engine: the city and the factors above 1, from a snapshot up to 3 days old. */
async function diagnosisContext(value, { db = prisma } = {}) {
  if (!radarEnabled()) return null;
  const key = cityKey(value) || defaultCity();
  const radar = await getRadar(key, { db });
  if (!radar.updatedAt || radar.stale) return { city: radar.city.name, factors: {}, radar: summary(radar) };
  const factors = Object.fromEntries(radar.diseases.filter((d) => d.factor > 1).map((d) => [d.disease, d.factor]));
  return { city: radar.city.name, factors, radar: summary(radar) };
}

/** A short version of the radar for the diagnosis report. */
function summary(radar) {
  return {
    city: radar.city.name,
    updatedAt: radar.updatedAt,
    stale: radar.stale,
    diseases: radar.diseases.map((d) => ({
      disease: d.disease, label: d.label, level: d.level, factor: d.factor,
      sources: d.sources.map((s) => ({ source: s.source, level: s.level, text: s.text, date: s.date ?? null, url: s.url ?? null, quoteVerified: s.quoteVerified ?? null })),
    })),
    sourcesOk: radar.sources ? Object.fromEntries(Object.entries(radar.sources).map(([k, v]) => [k, Boolean(v?.ok)])) : null,
  };
}

/** Server start: refresh the clinic's city when its snapshot is a day old, then check every 6 hours. */
function startRadarSchedule() {
  if (!radarEnabled()) return;
  const check = async () => {
    const key = defaultCity();
    try {
      const snapshot = await latestSnapshot(key);
      if (!snapshot || Date.now() - new Date(snapshot.createdAt).getTime() > REFRESH_AFTER_MS) await refreshCity(key);
    } catch (e) {
      logger.warn("outbreak: scheduled refresh failed", { city: key, message: e.message });
    }
  };
  setTimeout(check, 15000).unref();
  setInterval(check, 6 * HOUR).unref();
}

module.exports = { combine, refreshCity, getRadar, getHistory, diagnosisContext, startRadarSchedule, claudeAllowedNow, FACTORS, radarEnabled };
