const ENGINE_LABELS = {
  vision: "Local vision model",
  paddleocr: "PaddleOCR fallback",
  "pdf-text": "Digital PDF text",
  mixed: "Mixed readers",
};

const REASON_LABELS = {
  disabled: "Vision reading is disabled.",
  unavailable: "The local Ollama service could not be reached.",
  timeout: "The local vision model timed out.",
  invalid_output: "The local vision model returned invalid results.",
  invalid_configuration: "The local vision model configuration is invalid.",
  non_local_url: "The vision service URL must point to a local service.",
  redirect_not_allowed: "The local vision service redirected the request, which is not allowed.",
  invalid_image: "The report image could not be prepared for vision reading.",
  internal_error: "The vision reader failed unexpectedly.",
};

export function OcrEngineSummary({ report }) {
  const checked = report.crossCheckStatus === "completed";
  const label = ENGINE_LABELS[report.engine] || report.engine || "Configured OCR reader";

  return (
    <section
      aria-label="OCR engine result"
      className={`rounded-2xl border px-4 py-3 ${
        report.fallbackReason ? "border-amber-200 bg-amber-50/60" : "border-slate-200 bg-slate-50"
      }`}
    >
      <p className="text-sm font-semibold text-slate-900">
        Reading method: {label}
        {report.visionModel ? <span className="ml-1 text-xs font-normal text-slate-500">({report.visionModel})</span> : null}
      </p>
      {report.fallbackReason ? (
        <p className="mt-1 text-sm text-amber-800">
          {REASON_LABELS[report.fallbackReason] || "Vision reading failed."} PaddleOCR was used as the fallback.
        </p>
      ) : null}
      {checked ? (
        <p className="mt-1 text-xs text-slate-600">PaddleOCR independently cross-checked the vision results. Review highlighted differences.</p>
      ) : report.crossCheckStatus === "unavailable" ? (
        <p className="mt-1 text-xs text-amber-800">PaddleOCR cross-check was unavailable. Verify every value against the original report.</p>
      ) : report.crossCheckStatus === "disabled" ? (
        <p className="mt-1 text-xs text-slate-600">Independent PaddleOCR cross-check is disabled. Verify every value against the original report.</p>
      ) : null}
      <p className="mt-1 text-xs font-medium text-slate-600">
        OCR suggestions are not verified clinical results. A receptionist must check every value against the source report.
      </p>
    </section>
  );
}
