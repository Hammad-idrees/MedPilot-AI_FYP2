// Checks the answer of the external MedGemma service before any of it reaches a browser.
//
// The service runs outside this repository (a notebook behind a tunnel), so its answer is untrusted, like the heat-map
// service's (see xrayHeatmapService.js). The findings stay text. The heat map must be a PNG or JPEG data URL of sensible
// size, and the scores numbers from 0 to 100 (MedGemma reports percentages) under short plain names. A part that fails the
// check is dropped and named in `warnings`: the written findings are still worth showing without it.
const MAX_FINDINGS_CHARS = 20_000;
const MAX_HEATMAP_CHARS = 6_000_000;
const MAX_SCORES = 40;
const NAME_PATTERN = /^[A-Za-z][A-Za-z _-]{0,39}$/;
const HEATMAP_PATTERN = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

const cleanHeatmap = (raw) => (typeof raw === "string" && raw.length <= MAX_HEATMAP_CHARS && HEATMAP_PATTERN.test(raw) ? raw : undefined);

function cleanScores(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw);
  if (entries.length === 0 || entries.length > MAX_SCORES) return undefined;
  const scores = {};
  for (const [name, score] of entries) {
    if (!NAME_PATTERN.test(name) || typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) return undefined;
    scores[name.replace(/_/g, " ")] = score;
  }
  return scores;
}

/**
 * @param {{ findings: unknown, heatmap?: unknown, pathology_scores?: unknown }} raw what the service sent
 * @returns {{ findings: string, heatmap?: string, pathology_scores?: Record<string, number>, warnings: string[] }}
 */
function cleanWrittenResult(raw) {
  const warnings = [];
  const result = { findings: String(raw.findings).slice(0, MAX_FINDINGS_CHARS), warnings };

  if (raw.heatmap != null) {
    const heatmap = cleanHeatmap(raw.heatmap);
    if (heatmap) result.heatmap = heatmap;
    else warnings.push("The written-report service sent a heat map that could not be used, so it was left out.");
  }
  if (raw.pathology_scores != null) {
    const scores = cleanScores(raw.pathology_scores);
    if (scores) result.pathology_scores = scores;
    else warnings.push("The written-report service sent scores that did not make sense, so they were left out.");
  }
  return result;
}

module.exports = { cleanWrittenResult };
