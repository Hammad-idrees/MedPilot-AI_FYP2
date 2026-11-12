// Client for xray-service/: screening scores and a Grad-CAM heat map for one chest X-ray.
//
// The service is reached with a shared secret (XRAY_HEATMAP_API_KEY = XRAY_API_KEY there). Whatever it answers is checked
// field by field before anything reaches a browser: the image must be a PNG data URL of sensible size, the scores numbers
// between 0 and 1 under short plain names. The scores leave this module as percentages, which is what the page draws.
const logger = require("../utils/logger");

const MAX_HEATMAP_CHARS = 6_000_000;
const MAX_SCORES = 40;
const NAME_PATTERN = /^[A-Za-z][A-Za-z _-]{0,39}$/;

class HeatmapError extends Error {
  constructor(message, { status = 502, clientSafe = false } = {}) {
    super(message);
    this.name = "HeatmapError";
    this.status = status;
    this.clientSafe = clientSafe;
  }
}

const baseUrl = () => (process.env.XRAY_HEATMAP_URL || "").replace(/\/$/, "");
const timeoutMs = () => Number(process.env.XRAY_HEATMAP_TIMEOUT_MS) || 60_000;
const keyHeader = () => (process.env.XRAY_HEATMAP_API_KEY ? { "X-Xray-Key": process.env.XRAY_HEATMAP_API_KEY } : {});

const isConfigured = () => Boolean(baseUrl());

const humanName = (name) => name.replace(/_/g, " ");
const toPercent = (score) => Math.round(score * 1000) / 10;

function cleanScores(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HeatmapError("The X-ray service returned no scores");
  const entries = Object.entries(raw);
  if (entries.length === 0 || entries.length > MAX_SCORES) throw new HeatmapError("The X-ray service returned an unexpected number of scores");
  const scores = {};
  for (const [name, score] of entries) {
    if (!NAME_PATTERN.test(name) || typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) {
      throw new HeatmapError("The X-ray service returned a score that does not make sense");
    }
    scores[humanName(name)] = toPercent(score);
  }
  return scores;
}

function cleanBody(body) {
  const heatmap = body?.heatmap;
  if (typeof heatmap !== "string" || !heatmap.startsWith("data:image/png;base64,") || heatmap.length > MAX_HEATMAP_CHARS) {
    throw new HeatmapError("The X-ray service returned no usable heat map");
  }
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(heatmap)) throw new HeatmapError("The X-ray service returned a malformed heat map");
  const text = (value, max) => (typeof value === "string" ? value.slice(0, max) : undefined);
  const scores = cleanScores(body.pathology_scores);
  const topFindings = (Array.isArray(body.top_findings) ? body.top_findings : [])
    .slice(0, 10)
    .filter((item) => item && NAME_PATTERN.test(String(item.finding)) && Number.isFinite(item.score))
    .map((item) => ({ finding: humanName(item.finding), score: toPercent(Math.min(1, Math.max(0, item.score))) }));
  return {
    heatmap,
    pathology_scores: scores,
    top_findings: topFindings,
    target: typeof body.target === "string" && NAME_PATTERN.test(body.target) ? humanName(body.target) : undefined,
    blank: body.heatmap_blank === true,
    model: text(body.model, 120),
    disclaimer: text(body.disclaimer, 500),
  };
}

// The text shown when no written report is available: the highest scores, plainly labelled as scores.
function summarise({ top_findings: top, model }) {
  const lines = top.slice(0, 4).map((item) => `${item.finding}: ${item.score}%`);
  return (
    `Automated screening only (no written report was available). Highest model scores: ${lines.join(", ")}. ` +
    `These are scores from ${model || "a research model"}, not diagnoses.`
  );
}

/**
 * Sends one image to the service. Resolves with the cleaned result, or rejects with a HeatmapError whose
 * `clientSafe` message may be shown to the user (an unreadable image) and whose other messages are for the log.
 */
async function requestHeatmap(file) {
  const url = `${baseUrl()}/heatmap`;
  const form = new FormData();
  form.append("file", new Blob([file.buffer], { type: file.mimetype }), file.originalname || "xray.png");

  let response;
  try {
    response = await fetch(url, { method: "POST", headers: keyHeader(), body: form, signal: AbortSignal.timeout(timeoutMs()) });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    throw new HeatmapError(timedOut ? "The heat-map service took too long" : "The heat-map service is not reachable", { status: timedOut ? 504 : 503 });
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    logger.error("xray: the heat-map service refused this server's key (check XRAY_HEATMAP_API_KEY and XRAY_API_KEY)", { url });
    throw new HeatmapError("The heat-map service refused this server's credentials", { status: 502 });
  }
  if (response.status === 422 || response.status === 413 || response.status === 400) {
    const detail = typeof body?.detail === "string" ? body.detail.slice(0, 200) : "The image could not be analysed";
    throw new HeatmapError(detail, { status: 400, clientSafe: true });
  }
  if (!response.ok) throw new HeatmapError(`The heat-map service answered ${response.status}`);
  return cleanBody(body);
}

module.exports = { requestHeatmap, isConfigured, summarise, HeatmapError, cleanBody };
