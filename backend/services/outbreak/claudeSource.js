// Claude with live web search and web fetch: the part of the radar that no API offers.
//   - finds and opens NIH Pakistan's latest weekly surveillance report (a PDF with no API or index) and reads the
//     city's row;
//   - searches trusted local news and health-department notices for outbreaks not yet in official reports.
// Only public city-level information is searched; no patient data is ever sent.
//
// Nothing Claude says is trusted as is. Every signal must name a page Claude really opened or found in this request
// (checked against the tool results), on a trusted site, dated in the last 30 days, with a short quote. A quote
// found in the page text (or in an API citation of that page) is "verified"; otherwise the signal is downgraded one
// level. Anything that fails a check is dropped and listed in `rejected`.
const logger = require("../../utils/logger");
const { getClient, toAppError } = require("../claudeClient");
const { OUTBREAK_DISEASES } = require("./diseases");

const TRUSTED_DOMAINS = [
  "nih.org.pk", "who.int", "emro.who.int", "health.gov.pk", "nhsrc.gov.pk", "pshealthpunjab.gov.pk",
  "health.punjab.gov.pk", "sindhhealth.gov.pk", "health.kp.gov.pk", "dawn.com", "tribune.com.pk",
  "thenews.com.pk", "geo.tv", "brecorder.com", "app.com.pk", "radio.gov.pk",
];
const LEVELS = ["high", "medium", "low"];
const MAX_AGE_DAYS = 30;
const MAX_CONTINUATIONS = 4;

// Sonnet 5.5: about half the price of Opus per token; the radar runs once a day per city (OUTBREAK_MODEL overrides)
const outbreakModel = () => (process.env.OUTBREAK_MODEL || "claude-sonnet-5-5").trim();

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};
const trusted = (url) => {
  const host = hostOf(url);
  return Boolean(host) && TRUSTED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
};
const normUrl = (url) => String(url || "").trim().replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
const normText = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").replace(/[^\p{L}\p{N} ]/gu, "").trim();

function systemPrompt() {
  return [
    "You are a disease-surveillance analyst for a clinic in Pakistan. You find CURRENT outbreak activity for one city",
    "using web search and web fetch, and you report only what a source states. Never estimate or invent numbers.",
    "",
    "Steps:",
    "1. Find NIH Pakistan's most recent weekly IDSR / disease surveillance report (nih.org.pk, a PDF) and open it with",
    "   web fetch. Read the rows for the city (or its district/province) and the national alerts section.",
    "2. Search trusted news and health-department notices from the last 3 weeks for outbreaks in or near the city.",
    "3. Report each disease with real current activity as one signal.",
    "",
    "Rules:",
    "- Only these disease ids: " + OUTBREAK_DISEASES.join(", ") + ".",
    "  Map: cholera / acute watery diarrhoea -> gastroenteritis; influenza-like illness -> influenza;",
    "  pertussis -> whooping_cough; enteric fever / XDR typhoid -> typhoid; hepatitis A or E -> viral_hepatitis.",
    "- level: high = an outbreak, alert or clearly rising cases in or near the city; medium = cases reported above",
    "  usual or a provincial alert; low = mentioned but not unusual. Omit diseases with nothing current.",
    "- url: the exact page you read (from your search results or a page you fetched).",
    "- quote: copy 5-30 words EXACTLY from that page that support the signal (numbers included).",
    "- date: the publication or report date (YYYY-MM-DD). Nothing older than 30 days.",
    "",
    "Answer with ONLY one JSON object, no other text:",
    '{"signals":[{"disease":"dengue","level":"high","summary":"one sentence","cases":212,"period":"week 48",',
    '"date":"2026-12-05","url":"https://...","quote":"exact words"}],',
    '"nihReport":{"title":"...","week":48,"url":"https://...pdf"} or null}',
  ].join("\n");
}

const short = (v, n) => String(v ?? "").slice(0, n);

/**
 * URLs Claude really saw in this request, the text of pages it fetched (for checking quotes), and the trail shown to
 * doctors: each search (query and results) and each page Claude opened.
 */
function collectSources(contentBlocks) {
  const seen = new Set();
  const pageText = new Map();
  const citations = [];
  const calls = new Map(); // tool_use_id -> the search query or the fetched URL
  const searches = [];
  const fetched = [];
  for (const block of contentBlocks) {
    if (block.type === "server_tool_use" && block.id) calls.set(block.id, block.input || {});
    if (block.type === "web_search_tool_result") {
      const results = Array.isArray(block.content) ? block.content.filter((r) => r?.url) : [];
      for (const r of results) seen.add(normUrl(r.url));
      searches.push({
        query: short(calls.get(block.tool_use_id)?.query, 200),
        error: Array.isArray(block.content) ? null : short(block.content?.error_code || "search failed", 60),
        results: results.slice(0, 10).map((r) => ({ url: short(r.url, 500), title: short(r.title, 200), site: hostOf(r.url), age: short(r.page_age, 40) || null })),
      });
    }
    if (block.type === "web_fetch_tool_result" && block.content) {
      const failed = Boolean(block.content.error_code);
      const url = block.content.url || calls.get(block.tool_use_id)?.url;
      if (!failed && url) seen.add(normUrl(url));
      const source = block.content.content?.source;
      if (!failed && url && source?.type === "text" && typeof source.data === "string") pageText.set(normUrl(url), source.data);
      if (url) {
        fetched.push({
          url: short(url, 500), site: hostOf(url), title: short(block.content.content?.title, 200) || null,
          pdf: source?.media_type === "application/pdf" || /\.pdf($|\?)/i.test(url),
          ok: !failed, error: failed ? short(block.content.error_code, 60) : null,
        });
      }
    }
    if (block.type === "text" && Array.isArray(block.citations)) {
      for (const c of block.citations) if (c?.url && c.cited_text) citations.push({ url: normUrl(c.url), text: c.cited_text });
    }
  }
  return { seen, pageText, citations, trail: { searches, fetched } };
}

function parseAnswer(contentBlocks) {
  const text = contentBlocks.filter((b) => b.type === "text").map((b) => b.text).join("");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const downgrade = (level) => (level === "high" ? "medium" : "low");

/** Keeps only signals that pass every check; returns { signals, rejected }. */
function verifySignals(answer, { seen, pageText, citations }, now = new Date()) {
  const signals = [];
  const rejected = [];
  for (const s of Array.isArray(answer?.signals) ? answer.signals.slice(0, 20) : []) {
    const reject = (reason) => rejected.push({ disease: String(s?.disease || "").slice(0, 40), url: String(s?.url || "").slice(0, 300), reason });
    if (!s || !OUTBREAK_DISEASES.includes(s.disease)) { reject("not an outbreak disease"); continue; }
    if (!LEVELS.includes(s.level)) { reject("no valid level"); continue; }
    if (typeof s.url !== "string" || !trusted(s.url)) { reject("not a trusted site"); continue; }
    const url = normUrl(s.url);
    if (!seen.has(url)) { reject("the page was not in the search or fetch results"); continue; }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(s.date || "")) ? new Date(`${s.date}T00:00:00Z`) : null;
    const ageDays = date ? (now.getTime() - date.getTime()) / 86400000 : null;
    if (ageDays == null || ageDays > MAX_AGE_DAYS || ageDays < -2) { reject("missing or old date"); continue; }
    const quote = String(s.quote || "").slice(0, 400);
    if (normText(quote).split(" ").length < 3) { reject("no quote"); continue; }
    const q = normText(quote);
    const page = pageText.get(url);
    const verified =
      (page && normText(page).includes(q)) ||
      citations.some((c) => c.url === url && (normText(c.text).includes(q) || q.includes(normText(c.text))));
    signals.push({
      disease: s.disease,
      level: verified ? s.level : downgrade(s.level),
      claimedLevel: s.level,
      quoteVerified: Boolean(verified),
      summary: String(s.summary || "").slice(0, 300),
      cases: Number.isFinite(s.cases) ? s.cases : null,
      period: String(s.period || "").slice(0, 60),
      date: s.date,
      url: s.url.slice(0, 500),
      quote,
      site: hostOf(s.url),
    });
  }
  return { signals, rejected };
}

/**
 * Asks Claude (web search + web fetch) for the city's current outbreak signals and verifies them.
 * @returns {{ signals, rejected, nihReport, model, searches }}
 */
async function fetchClaudeSignals(city, { client, now = new Date() } = {}) {
  const anthropic = client || getClient("disease radar (Claude)");
  const today = now.toISOString().slice(0, 10);
  const messages = [{
    role: "user",
    content: `City: ${city.name} (${city.province}, Pakistan). NIH report names: ${city.nih.join(", ")}. Today: ${today}.\n` +
      "Report the current outbreak signals for this city as instructed.",
  }];
  const tools = [
    // no user_location: the API does not support Pakistan (PK) as a search location; the city is named in the prompt
    // limits keep one run cheap: each search result and fetched page is billed as input
    { type: "web_search_20260318", name: "web_search", max_uses: 4, allowed_domains: TRUSTED_DOMAINS },
    { type: "web_fetch_20260318", name: "web_fetch", max_uses: 2, allowed_domains: TRUSTED_DOMAINS,
      max_content_tokens: 20000, citations: { enabled: true } },
  ];
  const all = [];
  let response;
  try {
    for (let i = 0; i <= MAX_CONTINUATIONS; i += 1) {
      response = await anthropic.beta.messages.create({
        model: outbreakModel(),
        max_tokens: 16000,
        // a declined request is re-run on Anthropic's recommended fallback model
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: systemPrompt(),
        messages,
        tools,
      });
      all.push(...response.content);
      if (response.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: response.content });
    }
  } catch (error) {
    throw toAppError(error, "disease radar (Claude)");
  }
  logger.info("outbreak: Claude radar answered", {
    city: city.name, model: response.model, stopReason: response.stop_reason,
    inputTokens: response.usage?.input_tokens, outputTokens: response.usage?.output_tokens,
    searches: response.usage?.server_tool_use?.web_search_requests,
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined the radar request");
  const answer = parseAnswer(all);
  if (!answer) throw new Error("Claude's radar answer was not valid JSON");
  const sources = collectSources(all);
  const { signals, rejected } = verifySignals(answer, sources, now);
  const nih = answer.nihReport && typeof answer.nihReport.url === "string" && trusted(answer.nihReport.url) && sources.seen.has(normUrl(answer.nihReport.url))
    ? { title: String(answer.nihReport.title || "").slice(0, 200), week: Number.isInteger(answer.nihReport.week) ? answer.nihReport.week : null, url: answer.nihReport.url.slice(0, 500) }
    : null;
  return {
    signals, rejected, nihReport: nih, model: response.model, trail: sources.trail,
    searches: response.usage?.server_tool_use?.web_search_requests ?? null,
  };
}

module.exports = { fetchClaudeSignals, verifySignals, collectSources, parseAnswer, TRUSTED_DOMAINS, trusted };
