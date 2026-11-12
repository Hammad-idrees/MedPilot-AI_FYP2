export function DoctorSupportTicker() {
  return (
    <div
      style={{
        background:
          "linear-gradient(90deg, #1E40AF 0%, #2563EB 50%, #0EA5E9 100%)",
      }}
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-5 sm:px-4 md:px-8">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <div className="flex items-center gap-2 text-xs">
            <svg
              className="h-3.5 w-3.5 text-sky-200 opacity-90"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
              <polyline points="22,6 12,13 2,6" />
            </svg>
            <span className="font-semibold text-white">
              support@medpilot.ai
            </span>
          </div>

          <div className="hidden h-3.5 w-px bg-white/25 sm:block" />

          <div className="flex items-center gap-2 text-[11px] sm:text-xs">
            <svg
              className="h-3.5 w-3.5 text-sky-200 opacity-90"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12,6 12,12 16,14" />
            </svg>
            <span className="text-sky-100">
              Mon - Fri &nbsp;
              <span className="font-semibold text-white">
                8:00 AM - 7:00 PM
              </span>
            </span>
          </div>
        </div>

        <div
          className="flex w-full items-center justify-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-medium sm:w-auto sm:justify-end sm:py-1 sm:text-xs"
          style={{
            background: "rgba(255,255,255,0.14)",
            border: "1px solid rgba(255,255,255,0.22)",
            color: "#e0f2fe",
            letterSpacing: "0.03em",
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full bg-emerald-300"
            style={{ animation: "pulse 2s infinite" }}
          />
          Clinical workflow support
        </div>
      </div>
    </div>
  );
}
