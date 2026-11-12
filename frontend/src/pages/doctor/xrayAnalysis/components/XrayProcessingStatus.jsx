const STAGES = [
  "Loading image into analysis pipeline…",
  "Preprocessing scan — normalizing contrast…",
  "Running AI detection model…",
  "Mapping abnormality regions…",
  "Generating clinical findings report…",
];

export function XrayProcessingStatus({ stage = 0 }) {
  const pct = Math.min(100, Math.round(((stage + 1) / STAGES.length) * 100));

  return (
    <div className="flex flex-col items-center gap-6 py-16 text-center">
      {/* Pulsing scan ring */}
      <div className="relative flex h-24 w-24 items-center justify-center">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-200 opacity-50" />
        <span className="absolute inline-flex h-16 w-16 animate-ping rounded-full bg-indigo-300 opacity-40"
          style={{ animationDelay: "0.3s" }} />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-linear-to-br from-indigo-600 to-blue-500 shadow-lg shadow-indigo-200">
          <svg className="h-8 w-8 animate-spin text-white" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
          </svg>
        </div>
      </div>

      <div className="w-full max-w-sm">
        <p className="text-base font-bold text-slate-900">Analysing X-ray…</p>
        <p className="mt-1 text-sm text-slate-500">{STAGES[stage] || STAGES[0]}</p>

        <div className="mt-4 overflow-hidden rounded-full bg-slate-100" style={{ height: 6 }}>
          <div
            className="h-full rounded-full bg-linear-to-r from-indigo-500 to-blue-400 transition-[width] duration-700 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-1.5 text-xs font-semibold text-slate-500">{pct}%</p>
      </div>

      <div className="flex flex-col gap-1.5 text-left">
        {STAGES.map((s, i) => (
          <div key={i} className={`flex items-center gap-2 text-xs ${i <= stage ? "text-indigo-700 font-semibold" : "text-slate-500"}`}>
            {i < stage ? (
              <svg className="h-3.5 w-3.5 shrink-0 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
            ) : i === stage ? (
              <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
            ) : (
              <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-slate-200" />
            )}
            {s}
          </div>
        ))}
      </div>
    </div>
  );
}
