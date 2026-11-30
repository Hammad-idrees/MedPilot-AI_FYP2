const logger = require("../utils/logger");
const heatmapService = require("../services/xrayHeatmapService");
const { cleanWrittenResult } = require("../services/xrayWrittenCheck");

const NGROK_HEADER = { "ngrok-skip-browser-warning": "1" };

const medGemmaConfigured = () => Boolean((process.env.XRAY_AI_URL || "").trim());

function getXrayBase() {
  const url = (process.env.XRAY_AI_URL || "").replace(/\/$/, "");
  if (!url) throw new Error("XRAY_AI_URL is not configured in the environment.");
  return url;
}

const health = async (_req, res, next) => {
  try {
    const checks = {};
    if (medGemmaConfigured()) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(`${getXrayBase()}/health`, { headers: NGROK_HEADER, signal: controller.signal });
        checks.findings = upstream.ok ? "online" : "offline";
      } catch {
        checks.findings = "offline";
      } finally {
        clearTimeout(timeout);
      }
    }
    if (heatmapService.isConfigured()) {
      try {
        const upstream = await fetch(`${(process.env.XRAY_HEATMAP_URL || "").replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(8000) });
        checks.heatmap = upstream.ok ? "online" : "offline";
      } catch {
        checks.heatmap = "offline";
      }
    }
    const statuses = Object.values(checks);
    if (statuses.length === 0) return res.status(503).json({ status: "offline", detail: "No X-ray analysis service is configured" });
    if (statuses.every((status) => status === "offline")) return res.status(502).json({ status: "offline", ...checks });
    return res.json({ status: "online", ...checks });
  } catch (err) {
    next(err);
  }
};

// The written findings from the external MedGemma service. Resolves with the text, or rejects with an Error whose message
// says why (and `status` when the caller should answer with it).
async function requestWrittenFindings(file) {
  const base = getXrayBase();
  // Web API FormData + Blob so native fetch sets the multipart boundary itself.
  const form = new FormData();
  form.append("file", new Blob([file.buffer], { type: file.mimetype }), file.originalname || "xray.jpg");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000); // 2 min for model inference
  let upstream;
  try {
    upstream = await fetch(`${base}/analyze`, { method: "POST", headers: NGROK_HEADER, body: form, signal: controller.signal });
  } catch (err) {
    if (err.name === "AbortError") throw Object.assign(new Error("AI service timed out. The model may be loading — please retry."), { status: 504 });
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  const data = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    logger.warn("xray: upstream error", { status: upstream.status, data });
    throw Object.assign(new Error(data?.error || data?.message || data?.detail || `AI service returned ${upstream.status}`), { status: 502 });
  }
  if (data?.success === false) {
    const errMsg = data?.error || data?.message || data?.detail || "AI service reported a failure.";
    logger.warn("xray: AI service failure", { error: errMsg });
    throw Object.assign(new Error(`AI service error: ${errMsg}`), { status: 502 });
  }

  const findings =
    data?.findings ?? data?.result ?? data?.analysis ?? data?.text ?? data?.output ?? data?.response ?? (typeof data === "string" ? data : null);
  if (!findings) {
    logger.warn("xray: unexpected response shape", { data });
    throw Object.assign(new Error("Unexpected response from AI service. Check server logs for the actual shape."), { status: 502 });
  }
  return cleanWrittenResult({ findings, heatmap: data?.heatmap, pathology_scores: data?.pathology_scores });
}

// Written findings (external MedGemma) and the heat map (xray-service/) are independent: they run side by side and either
// can be missing. The doctor gets whatever worked, with a plain note about what did not.
const analyze = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No image file provided. Send the file under the key 'file'." });
    }
    const useWritten = medGemmaConfigured();
    const useHeatmap = heatmapService.isConfigured();
    if (!useWritten && !useHeatmap) {
      return res.status(503).json({ message: "No X-ray analysis service is configured (set XRAY_AI_URL and/or XRAY_HEATMAP_URL)." });
    }

    logger.info("xray: analysing", { filename: req.file.originalname, size: req.file.size, doctorId: req.user?.id, written: useWritten, heatmap: useHeatmap });

    const [written, heat] = await Promise.allSettled([
      useWritten ? requestWrittenFindings(req.file) : Promise.reject(new Error("not configured")),
      useHeatmap ? heatmapService.requestHeatmap(req.file) : Promise.reject(new Error("not configured")),
    ]);

    const warnings = [];
    // Only messages this controller wrote deliberately (they carry a status) are shown; a raw network error is not.
    // and only a short, single-line piece of them
    const reasonText = (error) => (error?.status ? String(error.message).replace(/\s+/g, " ").slice(0, 200) : "the service could not be reached");
    if (useWritten && written.status === "rejected") warnings.push(`Written findings are unavailable: ${reasonText(written.reason)}`);
    if (useHeatmap && heat.status === "rejected") {
      logger.warn("xray: heat map failed", { reason: heat.reason?.message });
      warnings.push(`Heat map is unavailable: ${heat.reason?.clientSafe ? heat.reason.message : "the service could not be reached"}`);
    }

    const writtenOk = written.status === "fulfilled";
    if (writtenOk) warnings.push(...written.value.warnings);
    const heatOk = heat.status === "fulfilled";
    if (!writtenOk && !heatOk) {
      const reason = (useWritten ? written.reason : heat.reason) || new Error("No result");
      const status = useHeatmap && !useWritten && heat.reason?.clientSafe ? 400 : reason.status || 502;
      return res.status(status).json({ message: reason.clientSafe ? reason.message : warnings.join(" ") || reason.message });
    }

    const response = { success: true, findings_source: writtenOk ? "medgemma" : "classifier", warnings };
    response.findings = writtenOk ? written.value.findings : heatmapService.summarise(heat.value);
    if (writtenOk && written.value.heatmap) response.heatmap = written.value.heatmap;
    if (writtenOk && written.value.pathology_scores) {
      response.pathology_scores = written.value.pathology_scores;
      response.scores_source = "medgemma";
    }
    if (heatOk) {
      response.heatmap = response.heatmap ?? heat.value.heatmap;
      // the classifier's scores are calibrated so that 0.5 is each finding's own cut-off: they are not probabilities
      if (!response.pathology_scores) response.scores_source = "classifier";
      response.pathology_scores = response.pathology_scores ?? heat.value.pathology_scores;
      response.top_findings = heat.value.top_findings;
      response.heatmap_target = heat.value.target;
      response.heatmap_model = heat.value.model;
      response.heatmap_blank = heat.value.blank;
      response.disclaimer = heat.value.disclaimer;
    }

    logger.info("xray: analysis complete", { doctorId: req.user?.id, source: response.findings_source, heatmap: heatOk });
    return res.json(response);
  } catch (err) {
    next(err);
  }
};

module.exports = { health, analyze };
