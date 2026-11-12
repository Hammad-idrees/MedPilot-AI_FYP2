import { Button } from "../../../components/ui/Button";

export function AdminOverviewCard({ isLoading, onRefresh }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-linear-to-br from-blue-900 via-blue-800 to-blue-700 p-6 shadow-lg ring-1 ring-white/10">
      {/* Decorative blobs */}
      <div
        className="pointer-events-none absolute -right-10 -top-10 h-52 w-52 rounded-full bg-blue-400/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-16 left-1/3 h-48 w-48 rounded-full bg-sky-400/15 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -left-8 top-1/2 h-40 w-40 -translate-y-1/2 rounded-full bg-indigo-500/15 blur-2xl"
        aria-hidden="true"
      />

      {/* Subtle grid texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            "linear-gradient(white 1px, transparent 1px), linear-gradient(90deg, white 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
        aria-hidden="true"
      />

      <div className="relative flex flex-wrap items-center justify-between gap-6">
        {/* Left: text */}
        <div className="flex items-start gap-4">
          {/* Icon badge */}
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5 text-white"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2a5 5 0 1 0 0 10A5 5 0 0 0 12 2z" />
              <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
              <circle cx="18" cy="8" r="3" />
              <path d="M21 14h-3a2 2 0 0 0-2 2v1" />
            </svg>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-300">
              Admin control center
            </div>
            <h1 className="mt-0.5 text-xl font-semibold leading-snug text-white">
              System Admin Dashboard
            </h1>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-white/65">
              View platform growth, monitor role activity, and keep operations
              stable from one dashboard.
            </p>

            {/* Status pills */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-400/25">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                System online
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white/70 ring-1 ring-white/15">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-300" />
                Live data
              </span>
            </div>
          </div>
        </div>

        {/* Right: action */}
        <Button
          variant="secondary"
          onClick={onRefresh}
          disabled={isLoading}
          className="shrink-0 border border-white/20 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 disabled:opacity-50"
        >
          {isLoading ? (
            <span className="flex items-center gap-2">
              <svg
                className="h-3.5 w-3.5 animate-spin text-white"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 100 16v-4l-3 3 3 3v-4a8 8 0 01-8-8z"
                />
              </svg>
              Refreshing…
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
                <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                <path d="M8 16H3v5" />
              </svg>
              Refresh stats
            </span>
          )}
        </Button>
      </div>
    </div>
  );
}
