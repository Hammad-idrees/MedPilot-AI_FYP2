import { useState } from "react";
import { XrayViewer } from "./XrayViewer";
import { AiFindingsPanel } from "./AiFindingsPanel";

/* ── Pathology score bar row ─────────────────────────────────────────────── */
function ScoreBar({ label, pct }) {
  const value = Math.min(100, Math.max(0, Number(pct) || 0));

  const color =
    value >= 60 ? { bar: "bg-red-500",    text: "text-red-600",    bg: "bg-red-50",    ring: "ring-red-100"    } :
    value >= 30 ? { bar: "bg-amber-400",  text: "text-amber-600",  bg: "bg-amber-50",  ring: "ring-amber-100"  } :
                  { bar: "bg-emerald-500", text: "text-emerald-600", bg: "bg-emerald-50", ring: "ring-emerald-100" };

  const riskLabel = value >= 60 ? "High" : value >= 30 ? "Moderate" : "Low";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800 leading-tight">{label}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${color.bg} ${color.text} ${color.ring}`}>
            {riskLabel}
          </span>
          <span className={`text-sm font-extrabold tabular-nums ${color.text}`}>
            {value.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-700 ${color.bar}`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

/* ── Pathology scores panel ──────────────────────────────────────────────── */
function PathologyScoresPanel({ pathologyScores, scoresSource }) {
  if (!pathologyScores || typeof pathologyScores !== "object") return null;

  const entries = Object.entries(pathologyScores).sort(([, a], [, b]) => Number(b) - Number(a));
  if (entries.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-sm shadow-indigo-200">
          <svg className="h-4 w-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">AI Pathology Scores</p>
          <p className="text-sm font-bold text-slate-900">Screening scores</p>
        </div>
        <span className="ml-auto rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-600 ring-1 ring-indigo-100">
          {entries.length} condition{entries.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Score bars */}
      <div className="px-5 py-4 space-y-4">
        {entries.map(([label, pct]) => (
          <ScoreBar key={label} label={label} pct={pct} />
        ))}
      </div>

      {scoresSource === "classifier" && (
        <p data-testid="xray-score-note" className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
          These scores are not probabilities. The classifier is calibrated so that 50% is its own cut-off for each finding: a score
          above 50% means the model counts that finding as present, and a score near 50% means the image sits right at that cut-off.
          The colours below are only a guide to the size of the score.
        </p>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3">
        {[
          { color: "bg-emerald-500", label: "Low (<30%)" },
          { color: "bg-amber-400",   label: "Moderate (30–60%)" },
          { color: "bg-red-500",     label: "High (>60%)" },
        ].map(({ color, label }) => (
          <div key={label} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${color}`} />
            <span className="text-[10px] text-slate-500">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Small result banner ─────────────────────────────────────────────────── */
function AnalysisBanner({ fileName, hasHeatmap, hasScores, title }) {
  const now = new Date().toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

  return (
    <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-blue-50 to-indigo-50 px-5 py-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-sm shadow-indigo-200">
            <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Analysis Complete</p>
            <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasHeatmap && (
            <span className="flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-[10px] font-bold text-orange-600 ring-1 ring-orange-100">
              🔥 Heatmap
            </span>
          )}
          {hasScores && (
            <span className="flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-600 ring-1 ring-indigo-100">
              📊 Scores
            </span>
          )}
          <div className="flex flex-col items-end gap-0.5">
            <span className="truncate max-w-[180px] text-xs font-semibold text-slate-700">{fileName}</span>
            <span className="text-[10px] text-slate-500">{now}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── What the heat map is, and what did not work ─────────────────────────── */
function AnalysisNotices({ notices }) {
  const warnings = notices?.warnings ?? [];
  const showMapNote = Boolean(notices?.heatmapTarget || notices?.disclaimer);
  if (warnings.length === 0 && !showMapNote) return null;

  return (
    <div className="flex flex-col gap-2" data-testid="xray-notices">
      {warnings.map((warning) => (
        <div key={warning} role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800">
          {warning}
        </div>
      ))}
      {showMapNote && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
          {notices.heatmapTarget && (
            <p>
              The heat map explains the finding <strong className="text-slate-800">{notices.heatmapTarget}</strong>
              {notices.model ? ` (${notices.model})` : ""}. Warmer colours mark the parts of the (square, centre-cropped) image that raised that score.
            </p>
          )}
          {notices.heatmapBlank && (
            <p className="mt-1 font-semibold text-amber-700">
              Nothing in this image raised any finding's score, so the map is blank. A blank map does not mean the image is normal.
            </p>
          )}
          {notices.disclaimer && <p className="mt-1 text-slate-500">{notices.disclaimer}</p>}
        </div>
      )}
    </div>
  );
}

/* ── Main ────────────────────────────────────────────────────────────────── */
export function XrayViewerStep({
  imageUrl, findings, heatmap, pathologyScores, notices, fileName, onReset,
  selectedPatientId, onSaveReport, savingReport, reportSaved, saveError,
}) {
  const hasBoxes = Array.isArray(findings) && findings.some((f) => f.box);
  const [showOverlay, setShowOverlay] = useState(true);

  return (
    <div className="flex flex-col gap-5">
      {/* Banner */}
      <AnalysisBanner
        fileName={fileName}
        hasHeatmap={!!heatmap}
        hasScores={!!pathologyScores && Object.keys(pathologyScores).length > 0}
        title={notices?.findingsSource === "classifier" ? "X-ray screening scores" : "MedGemma X-ray Report"}
      />

      <AnalysisNotices notices={notices} />

      {/* Sub-header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Review the scan and AI findings below</p>
        <div className="flex flex-wrap items-center gap-2">
          {/* Save to Patient Record */}
          {reportSaved ? (
            <span className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700">
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
              Saved to patient record
            </span>
          ) : (
            <button
              type="button"
              onClick={onSaveReport}
              disabled={!selectedPatientId || savingReport}
              title={!selectedPatientId ? "Select a patient above to save" : "Save X-ray report to patient record"}
              className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 shadow-sm transition-all hover:bg-blue-100 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
              </svg>
              {savingReport ? "Saving…" : "Save to Patient Record"}
            </button>
          )}

          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 shadow-sm transition-all hover:bg-slate-50 hover:shadow-md"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Upload new scan
          </button>
        </div>
      </div>

      {/* Save error */}
      {saveError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700">
          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          {saveError}
        </div>
      )}

      {/* 2-col layout: viewer (left) + right panel */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        {/* Viewer */}
        <div className="xl:col-span-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-bold text-slate-700">Scan viewer</span>
              <span className="text-[10px] text-slate-500">Adjust brightness &amp; contrast below</span>
            </div>
            <XrayViewer
              imageUrl={imageUrl}
              heatmapUrl={heatmap}
              findings={findings}
              showOverlay={showOverlay && hasBoxes}
              onToggleOverlay={hasBoxes ? () => setShowOverlay((v) => !v) : null}
            />
          </div>
        </div>

        {/* Right panel: scores + findings */}
        <div className="xl:col-span-2 flex flex-col gap-4">
          {/* Pathology scores — shown first when available */}
          <PathologyScoresPanel pathologyScores={pathologyScores} scoresSource={notices?.scoresSource} />

          {/* AI findings text */}
          <AiFindingsPanel findings={findings} />
        </div>
      </div>
    </div>
  );
}
