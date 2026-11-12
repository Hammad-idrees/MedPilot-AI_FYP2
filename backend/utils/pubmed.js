// Pure helpers for the PubMed E-utilities proxy. Everything that comes back from NCBI is reduced to a fixed set
// of plain-text fields here, so nothing from the remote response reaches the browser unchecked.

const MIN_QUERY = 3;
const MAX_QUERY = 200;
const MAX_AUTHORS = 3;
const MAX_TITLE = 400;

// Appended to the (parenthesised) user text. The key is the only thing the client controls.
const FILTERS = {
  reviews: "(systematic[sb] OR meta-analysis[pt] OR review[pt])",
  trials: "randomized controlled trial[pt]",
  guidelines: "(practice guideline[pt] OR guideline[pt])",
};

function normalizeQuery(input) {
  if (typeof input !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const text = input.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return text.length >= MIN_QUERY && text.length <= MAX_QUERY ? text : null;
}

function buildSearchTerm(text, filter) {
  return Object.hasOwn(FILTERS, filter) ? `(${text}) AND ${FILTERS[filter]}` : text;
}

function parseSearchResponse(body) {
  const result = body && typeof body === "object" ? body.esearchresult : null;
  const total = Number.parseInt(result?.count, 10);
  const ids = Array.isArray(result?.idlist) ? result.idlist.filter((id) => /^\d{1,10}$/.test(String(id))).map(String) : [];
  return { total: Number.isFinite(total) && total > 0 ? total : 0, ids };
}

const stripMarkup = (text) => String(text ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

function formatAuthors(authors) {
  if (!Array.isArray(authors) || authors.length === 0) return "";
  const names = authors.map((a) => stripMarkup(a?.name)).filter(Boolean);
  const shown = names.slice(0, MAX_AUTHORS).join(", ");
  return names.length > MAX_AUTHORS ? `${shown}, et al.` : shown;
}

function parseSummaryResponse(body, orderedIds) {
  const records = body && typeof body === "object" ? body.result : null;
  if (!records) return [];

  return orderedIds.flatMap((id) => {
    const record = records[id];
    if (!record || typeof record !== "object") return [];
    const doi = Array.isArray(record.articleids) ? record.articleids.find((a) => a?.idtype === "doi")?.value : null;
    const published = stripMarkup(record.pubdate);
    const year = Number.parseInt(published, 10);
    return [
      {
        pmid: String(id),
        title: stripMarkup(record.title).slice(0, MAX_TITLE),
        journal: stripMarkup(record.source),
        published,
        year: Number.isFinite(year) ? year : null,
        authors: formatAuthors(record.authors),
        doi: typeof doi === "string" && doi.trim() ? doi.trim() : null,
        types: Array.isArray(record.pubtype) ? record.pubtype.map(stripMarkup).filter(Boolean).slice(0, 5) : [],
        url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      },
    ];
  });
}

module.exports = { normalizeQuery, buildSearchTerm, parseSearchResponse, parseSummaryResponse, FILTERS, MAX_QUERY, MIN_QUERY };
