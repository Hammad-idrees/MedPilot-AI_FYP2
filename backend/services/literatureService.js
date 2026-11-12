const logger = require("../utils/logger");
const { AppError, ValidationError } = require("../utils/errors");
const { normalizeQuery, buildSearchTerm, parseSearchResponse, parseSummaryResponse } = require("../utils/pubmed");

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const TOOL_NAME = "medpilot-ai";
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;
// NCBI allows 3 requests a second without an API key and 10 with one.
const SPACING_MS_NO_KEY = 350;
const SPACING_MS_WITH_KEY = 110;

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A PubMed search for the doctor's own words. Only that text, the tool name and (optional) contact details
// leave the server: never a patient identifier. Results are cached briefly and calls are spaced for NCBI.
function createLiteratureService({ fetchImpl = (...args) => fetch(...args), now = Date.now, sleep = realSleep, env = process.env } = {}) {
  const cache = new Map();
  const spacing = env.NCBI_API_KEY ? SPACING_MS_WITH_KEY : SPACING_MS_NO_KEY;
  let nextSlot = 0;
  let queue = Promise.resolve();

  // Calls go one after another, each at least `spacing` after the previous one started.
  function throttled(task) {
    const run = queue.then(async () => {
      const wait = nextSlot - now();
      if (wait > 0) await sleep(wait);
      nextSlot = now() + spacing;
      return task();
    });
    queue = run.catch(() => {});
    return run;
  }

  function commonParams() {
    const params = { tool: TOOL_NAME };
    if (env.NCBI_EMAIL) params.email = env.NCBI_EMAIL;
    if (env.NCBI_API_KEY) params.api_key = env.NCBI_API_KEY;
    return params;
  }

  async function callNcbi(endpoint, params) {
    const url = `${EUTILS}/${endpoint}?${new URLSearchParams({ ...commonParams(), ...params })}`;
    let response;
    try {
      response = await throttled(() => fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }));
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw new AppError("PubMed took too long to answer. Try again in a moment.", 504);
      }
      logger.warn("literature: PubMed unreachable", { message: error?.message });
      throw new AppError("PubMed could not be reached from the server.", 502);
    }
    if (response.status === 429) throw new AppError("PubMed is busy right now. Try again in a few seconds.", 503);
    if (!response.ok) {
      logger.warn("literature: PubMed error", { status: response.status });
      throw new AppError("PubMed returned an error.", 502);
    }
    try {
      return await response.json();
    } catch {
      throw new AppError("PubMed returned an unreadable answer.", 502);
    }
  }

  function remember(key, value) {
    cache.delete(key);
    cache.set(key, { value, at: now() });
    while (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
  }

  async function search(rawQuery, { filter, limit } = {}) {
    const text = normalizeQuery(rawQuery);
    if (!text) throw new ValidationError("Enter between 3 and 200 characters to search.");
    const retmax = Math.min(Math.max(Number.parseInt(limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);

    const key = `${text.toLowerCase()}|${filter || ""}|${retmax}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_TTL_MS) return { ...hit.value, cached: true };

    const found = parseSearchResponse(
      await callNcbi("esearch.fcgi", {
        db: "pubmed",
        term: buildSearchTerm(text, filter),
        retmax: String(retmax),
        retmode: "json",
        sort: "relevance",
      }),
    );

    const results = found.ids.length
      ? parseSummaryResponse(
          await callNcbi("esummary.fcgi", { db: "pubmed", id: found.ids.join(","), retmode: "json" }),
          found.ids,
        )
      : [];

    const value = { query: text, total: found.total, results, source: "PubMed", cached: false };
    remember(key, value);
    return value;
  }

  return { search, cacheSize: () => cache.size };
}

module.exports = { createLiteratureService, ...createLiteratureService(), MAX_LIMIT };
