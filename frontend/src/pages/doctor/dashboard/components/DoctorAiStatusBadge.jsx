import { useAiEngineStatus } from "../../../../features/aiEngine/hooks/useAiEngineStatus";

const STATUS_META = {
  online: {
    dot: "bg-emerald-400",
    label: "AI Engine · Online",
    pill: "border-emerald-200 bg-emerald-50 text-emerald-700",
    pulse: true,
  },
  degraded: {
    dot: "bg-amber-400",
    label: "AI Engine · Degraded",
    pill: "border-amber-200 bg-amber-50 text-amber-700",
    pulse: false,
  },
  offline: {
    dot: "bg-red-400",
    label: "AI Engine · Offline",
    pill: "border-red-200 bg-red-50 text-red-700",
    pulse: false,
  },
  unknown: {
    dot: "bg-slate-300",
    label: "AI Engine · Checking…",
    pill: "border-slate-200 bg-slate-50 text-slate-500",
    pulse: false,
  },
};

export function DoctorAiStatusBadge() {
  const { status, detail, ping } = useAiEngineStatus();
  const meta = STATUS_META[status] || STATUS_META.unknown;

  return (
    <button
      type="button"
      onClick={ping}
      title={
        detail
          ? `Model: ${detail.base_model || "—"} · Device: ${detail.device || "—"}`
          : "Click to refresh"
      }
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition hover:opacity-80 ${meta.pill}`}
    >
      <span className="relative flex h-2 w-2">
        {meta.pulse && (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${meta.dot}`} />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${meta.dot}`} />
      </span>
      {meta.label}
    </button>
  );
}
