import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { httpRequest, HttpError } from "../../../services/httpClient";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { useSaveXrayReport } from "../../../features/patientRecords/hooks/useSaveXrayReport";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { XrayUploadStep } from "./components/XrayUploadStep";
import { XrayViewerStep } from "./components/XrayViewerStep";
import { XrayProcessingStatus } from "./components/XrayProcessingStatus";

function AiStatusBadge({ status }) {
  const meta = {
    checking: {
      dot: "animate-pulse bg-slate-400",
      pill: "border-slate-200 bg-slate-50 text-slate-500",
      label: "AI · Checking…",
    },
    online: {
      dot: "bg-emerald-500",
      pill: "border-emerald-200 bg-emerald-50 text-emerald-700",
      label: "AI · Online",
    },
    offline: {
      dot: "bg-red-500",
      pill: "border-red-200 bg-red-50 text-red-700",
      label: "AI · Offline",
    },
  }[status] ?? {
    dot: "bg-slate-400",
    pill: "border-slate-200 bg-slate-50 text-slate-500",
    label: "AI · Unknown",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.pill}`}
    >
      <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function DoctorXrayPage() {
  const { user, logout, token } = useAuth();
  const { patients } = useMyAssignedPatients();
  const { save: saveReport, saving: savingReport, saved: reportSaved, error: saveError } = useSaveXrayReport();

  const [aiStatus, setAiStatus] = useState("checking");
  const [step, setStep] = useState(1); // 1=upload, 1.5=processing, 2=results
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState(null);
  const [processingStage, setProcessingStage] = useState(0);
  const [findings, setFindings] = useState(null); // plain-text string from API
  const [heatmap, setHeatmap] = useState(null); // base64 string or null
  const [pathologyScores, setPathologyScores] = useState(null); // { disease: pct, … } or null
  const [notices, setNotices] = useState(null); // warnings, what the heat map explains, the disclaimer
  const [apiError, setApiError] = useState(null);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const stageTimerRef = useRef(null);
  const abortRef = useRef(null);

  // ── Health check on mount ─────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    httpRequest("/xray/health", { method: "GET", token })
      .then(() => {
        if (!cancelled) setAiStatus("online");
      })
      .catch(() => {
        if (!cancelled) setAiStatus("offline");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // ── Cleanup on unmount ────────────────────────────────────────────────────
  const imageUrlRef = useRef(imageUrl);
  imageUrlRef.current = imageUrl;
  useEffect(
    () => () => {
      clearTimeout(stageTimerRef.current);
      abortRef.current?.abort();
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    },
    [],
  );

  // ── Fake-progress ticker while the real request runs ─────────────────────
  const startProgressTicker = useCallback(() => {
    const STAGE_COUNT = 5;
    let stage = 0;
    const DELAYS = [900, 1400, 2200, 3000, 4000]; // ms between stage bumps

    const tick = () => {
      stage++;
      setProcessingStage(stage);
      if (stage < STAGE_COUNT - 1) {
        stageTimerRef.current = setTimeout(tick, DELAYS[stage] ?? 2000);
      }
      // Purposely stop before the last stage — the real response will finish it
    };
    stageTimerRef.current = setTimeout(tick, DELAYS[0]);
  }, []);

  // ── Kick off analysis ─────────────────────────────────────────────────────
  const runAnalysis = useCallback(
    async (file) => {
      clearTimeout(stageTimerRef.current);
      abortRef.current?.abort();

      const url = URL.createObjectURL(file);
      setImageFile(file);
      setImageUrl(url);
      setStep(1.5);
      setProcessingStage(0);
      setFindings(null);
      setHeatmap(null);
      setPathologyScores(null);
      setNotices(null);
      setApiError(null);

      startProgressTicker();

      abortRef.current = new AbortController();

      try {
        const formData = new FormData();
        formData.append("file", file);

        // httpRequest doesn't handle FormData natively — use fetch directly with the token
        const res = await fetch(
          `${import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api"}/xray/analyze`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: formData,
            signal: abortRef.current.signal,
          },
        );

        clearTimeout(stageTimerRef.current);
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const msg = data?.message || `Request failed (${res.status})`;
          setApiError(msg);
          setStep(1);
          return;
        }

        setProcessingStage(5);
        setTimeout(() => {
          setFindings(data.findings ?? null);
          setHeatmap(data.heatmap ?? null);
          setPathologyScores(data.pathology_scores ?? null);
          setNotices({
            warnings: Array.isArray(data.warnings) ? data.warnings : [],
            findingsSource: data.findings_source ?? null,
            heatmapTarget: data.heatmap_target ?? null,
            heatmapBlank: data.heatmap_blank === true,
            scoresSource: data.scores_source ?? null,
            model: data.heatmap_model ?? null,
            disclaimer: data.disclaimer ?? null,
          });
          setStep(2);
        }, 600);
      } catch (err) {
        clearTimeout(stageTimerRef.current);
        if (err.name === "AbortError") return;
        const msg =
          err instanceof HttpError
            ? err.message
            : err?.message || "Something went wrong. Please try again.";
        setApiError(msg);
        setStep(1);
      }
    },
    [token, startProgressTicker],
  );

  const handleReset = () => {
    clearTimeout(stageTimerRef.current);
    abortRef.current?.abort();
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setStep(1);
    setImageFile(null);
    setImageUrl(null);
    setFindings(null);
    setHeatmap(null);
    setPathologyScores(null);
    setNotices(null);
    setProcessingStage(0);
    setApiError(null);
  };

  const handleSaveReport = () => {
    if (!selectedPatientId) return;
    saveReport({
      patientId:      Number(selectedPatientId),
      findings:       findings,
      pathologyScores: pathologyScores || null,
      imageName:      imageFile?.name || null,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-7xl px-4 py-8 md:px-8">

        {/* ── Page banner ── */}
        {(() => {
          const XRAY_STEPS = [
            { n: 1, label: "Upload",    sub: "Select & upload the chest X-ray image" },
            { n: 2, label: "Results",   sub: "AI findings, heatmap & pathology scores" },
          ];
          const displayStep = Math.floor(step); // 1.5 counts as step 1 (processing)
          return (
            <div className="relative mb-8 overflow-hidden rounded-2xl bg-linear-to-r from-blue-700 via-blue-600 to-indigo-600 px-6 py-6 shadow-lg shadow-blue-500/25">
              {/* decorative blobs */}
              <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-white/5 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-10 left-1/3 h-40 w-40 rounded-full bg-indigo-400/20 blur-2xl" />

              <div className="relative flex flex-wrap items-center justify-between gap-6">

                {/* Left — icon + title */}
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
                    <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
                      AI Radiology · Powered by MedGemma
                    </p>
                    <h1 className="mt-0.5 text-xl font-extrabold leading-tight text-white">
                      Chest X-ray Analysis
                    </h1>
                    <p className="mt-1 text-sm text-blue-100/80">
                      {XRAY_STEPS[Math.max(0, displayStep - 1)]?.sub}
                    </p>
                  </div>
                </div>

                {/* Right — AI status badge + step indicator */}
                <div className="flex flex-wrap items-center gap-6">
                  <AiStatusBadge status={aiStatus} />

                  {/* Step nodes */}
                  <div className="flex items-center gap-0">
                    {XRAY_STEPS.map((s, i) => {
                      const done    = displayStep > s.n;
                      const active  = displayStep === s.n || (s.n === 1 && step === 1.5);
                      const pending = displayStep < s.n && step !== 1.5;
                      return (
                        <div key={s.n} className="flex items-center">
                          {i > 0 && (
                            <div className={`h-px w-10 md:w-16 transition-colors ${done ? "bg-white/70" : active ? "bg-white/40" : "bg-white/20"}`} />
                          )}
                          <div className="flex flex-col items-center gap-1.5">
                            <div className={[
                              "flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold transition-all duration-200",
                              done    ? "bg-emerald-400 text-white shadow-md shadow-emerald-500/40" : "",
                              active  ? "bg-white text-blue-700 shadow-lg shadow-black/20 ring-4 ring-white/30" : "",
                              pending ? "bg-white/15 text-white/70 ring-1 ring-white/20" : "",
                            ].join(" ")}>
                              {done ? (
                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                </svg>
                              ) : s.n === 1 && step === 1.5 ? (
                                <svg className="h-4 w-4 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                </svg>
                              ) : s.n}
                            </div>
                            <span className={[
                              "hidden text-[10px] font-semibold md:block whitespace-nowrap",
                              active  ? "text-white" : done ? "text-emerald-300" : "text-white/70",
                            ].join(" ")}>
                              {s.label}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* API error banner */}
        {apiError && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-3">
            <svg
              className="mt-0.5 h-5 w-5 shrink-0 text-red-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
              />
            </svg>
            <p className="text-sm font-semibold text-red-700">{apiError}</p>
          </div>
        )}

        {/* ── Patient selector (always visible) ── */}
        <div className="mb-6 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <label className="mb-2 block text-xs font-bold text-slate-700">
            Link to patient
            <span className="ml-1 font-normal text-slate-500">(required to save the report)</span>
          </label>
          <select
            aria-label="Link to patient"
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          >
            <option value="">— Select a patient —</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} (#{p.id})
              </option>
            ))}
          </select>
        </div>

        {/* ── Step 1 — Upload ── */}
        {step === 1 && <XrayUploadStep onFile={runAnalysis} />}

        {/* ── Step 1.5 — Processing ── */}
        {step === 1.5 && (
          <div className="mx-auto max-w-md">
            <XrayProcessingStatus stage={processingStage} />
          </div>
        )}

        {/* ── Step 2 — Results ── */}
        {step === 2 && imageUrl && findings && (
          <XrayViewerStep
            imageUrl={imageUrl}
            findings={findings}
            heatmap={heatmap}
            pathologyScores={pathologyScores}
            notices={notices}
            fileName={imageFile?.name || "chest-xray.jpg"}
            onReset={handleReset}
            selectedPatientId={selectedPatientId}
            onSaveReport={handleSaveReport}
            savingReport={savingReport}
            reportSaved={reportSaved}
            saveError={saveError}
          />
        )}
      </main>
    </div>
  );
}
