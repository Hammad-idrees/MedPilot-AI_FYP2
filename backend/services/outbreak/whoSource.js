// WHO Disease Outbreak News (public JSON API, no key): official outbreak alerts that name Pakistan, last 90 days.
// Country-level and rare, so it marks large national outbreaks only.
const { matchOutbreakDisease } = require("./diseases");

const WHO_URL = "https://www.who.int/api/news/diseaseoutbreaknews";
const WINDOW_DAYS = 90;

async function fetchWho({ fetchImpl = fetch, now = new Date() } = {}) {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const query = new URLSearchParams({
    $filter: `PublicationDate ge ${since}T00:00:00Z`,
    $orderby: "PublicationDate desc",
    $select: "Title,PublicationDate,UrlName",
    $top: "50",
  });
  const response = await fetchImpl(`${WHO_URL}?${query}`, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`WHO API responded with status ${response.status}`);
  const body = await response.json();
  const items = [];
  for (const row of Array.isArray(body?.value) ? body.value : []) {
    const title = String(row.Title || "");
    // Pakistan alerts, plus global/regional alerts for a disease (e.g. "Dengue - Global") as weaker evidence
    const pakistan = /pakistan/i.test(title);
    const regional = /global|multi-country|region/i.test(title);
    if (!pakistan && !regional) continue;
    const disease = matchOutbreakDisease(title);
    if (!disease) continue;
    items.push({
      disease,
      scope: pakistan ? "pakistan" : "global",
      title: title.slice(0, 200),
      date: String(row.PublicationDate || "").slice(0, 10),
      url: row.UrlName ? `https://www.who.int/emergencies/disease-outbreak-news/item/${encodeURIComponent(row.UrlName)}` : WHO_URL,
    });
  }
  return items;
}

module.exports = { fetchWho, WHO_URL };
