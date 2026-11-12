export function OcrConfidenceBar({ confidence }) {
  if (confidence == null) return null;
  const pct = Math.min(100, Math.max(0, Number(confidence)));
  const color =
    pct >= 85 ? "from-emerald-500 to-teal-500" :
    pct >= 60 ? "from-amber-400 to-orange-400" :
                "from-red-400 to-rose-500";
  const label =
    pct >= 85 ? "High confidence" :
    pct >= 60 ? "Medium confidence" :
                "Low confidence — review carefully";
  const textColor =
    pct >= 85 ? "text-emerald-700" :
    pct >= 60 ? "text-amber-700" :
                "text-red-700";

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          OCR Confidence
        </span>
        <span className={`text-sm font-bold ${textColor}`}>{Math.round(pct)}%</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full bg-linear-to-r ${color} transition-[width] duration-700 ease-out`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className={`mt-1.5 text-[11px] font-medium ${textColor}`}>{label}</p>
    </div>
  );
}
