import { STATUS, fmtDate, num, rangeText } from "./labResultMeta";

// Shared components for showing lab results: the range bar and one result row.

/**
 * Where a value sits against its normal range: a grey track with the normal zone in green and a marker
 * for the patient's value. Drawn only when the range is known.
 */
export function RangeBar({ value, refLow, refHigh, dotCls }) {
  const v = num(value);
  const lo = num(refLow);
  const hi = num(refHigh);
  if (v === null || (lo === null && hi === null)) return null;

  // a scale wide enough to show the normal zone with room either side, and the value
  const low = lo ?? 0;
  const high = hi ?? low * 2;
  const span = Math.max(high - low, Math.abs(high) * 0.1, 1e-6);
  let min = low - span * 0.6;
  let max = high + span * 0.6;
  min = Math.min(min, v - span * 0.1);
  max = Math.max(max, v + span * 0.1);
  if (lo !== null && lo >= 0) min = Math.max(min, 0);
  const pct = (x) => ((x - min) / (max - min)) * 100;

  return (
    <div className="mt-2" aria-hidden="true">
      <div className="relative h-2 rounded-full bg-slate-100">
        <div className="absolute inset-y-0 rounded-full bg-emerald-200" style={{ left: `${pct(low)}%`, width: `${pct(high) - pct(low)}%` }} />
        <div
          className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ${dotCls}`}
          style={{ left: `${Math.min(98, Math.max(2, pct(v)))}%` }}
        />
      </div>
    </div>
  );
}


export function ResultRow({ f }) {
  const status = STATUS[f.flag] ?? { label: f.flag.replaceAll("_", " ").toLowerCase(), icon: null, cls: "bg-slate-100 text-slate-700", dot: "bg-slate-500" };
  const Icon = status.icon;
  const range = rangeText(f);
  return (
    <li className="rounded-xl bg-white p-3.5 ring-1 ring-inset ring-slate-200" aria-label={`${f.testName}: ${f.value} ${f.unit || ""}, ${status.label}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-slate-700">{f.testName}</span>
        <span className="flex items-baseline gap-2">
          <span className="text-lg font-bold tabular-nums text-slate-900">{f.value}</span>
          <span className="text-xs text-slate-500">{f.unit}</span>
          <span className={`inline-flex items-center gap-0.5 self-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.cls}`}>
            {Icon ? <Icon size={11} strokeWidth={3} aria-hidden="true" /> : null}
            {status.label}
          </span>
        </span>
      </div>
      <RangeBar value={f.value} refLow={f.refLow} refHigh={f.refHigh} dotCls={status.dot} />
      <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
        <span>{range}</span>
        <span>
          {fmtDate(f.reportDate)}
          {f.stale ? <span className="ml-1 font-semibold text-amber-700">· over 3 months old</span> : null}
        </span>
      </div>
    </li>
  );
}
