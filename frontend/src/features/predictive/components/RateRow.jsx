// One rate from the clinic overview: what it measures, numerator over denominator, a bar and the dates of the results used.
// The number is always written out, so the bar is only a picture of it (hidden from assistive technology). A rate the server
// hid because the group was too small is said in words and drawn hatched; nothing is estimated in its place.

import { useId } from "react";

const BAR_WIDTH = 120;
const BAR_HEIGHT = 10;

function Bar({ rate, suppressed }) {
  const patternId = `hidden-${useId().replace(/:/g, "")}`;
  const fill = suppressed ? 0 : Math.max(0, Math.min(100, rate ?? 0));
  return (
    <svg width={BAR_WIDTH} height={BAR_HEIGHT} viewBox={`0 0 ${BAR_WIDTH} ${BAR_HEIGHT}`} aria-hidden="true" focusable="false" className="shrink-0 text-slate-700">
      <defs>
        <pattern id={patternId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="2" strokeOpacity="0.35" />
        </pattern>
      </defs>
      <rect x="0.5" y="0.5" width={BAR_WIDTH - 1} height={BAR_HEIGHT - 1} fill={suppressed ? `url(#${patternId})` : "none"} stroke="currentColor" strokeOpacity="0.4" />
      {fill > 0 ? <rect x="0.5" y="0.5" width={((BAR_WIDTH - 1) * fill) / 100} height={BAR_HEIGHT - 1} fill="currentColor" fillOpacity="0.75" /> : null}
    </svg>
  );
}

const range = (rate) => {
  if (!rate.oldestResult) return null;
  return rate.oldestResult === rate.newestResult ? `Results from ${rate.newestResult}` : `Results from ${rate.oldestResult} to ${rate.newestResult}`;
};

export function RateRow({ rate }) {
  const text = rate.suppressed ? "Hidden: a group of fewer than 5 patients" : rate.denominator === 0 ? "No patients in this group" : `${rate.numerator} of ${rate.denominator} (${rate.rate}%)`;
  return (
    <li className="grid gap-1 border-b border-slate-100 py-2 last:border-0 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4">
      <div>
        <p className="text-sm font-semibold text-slate-800">{rate.label}</p>
        <details className="text-[11px] text-slate-500">
          <summary className="cursor-pointer text-blue-700">Basis</summary>
          <p className="mt-0.5">{rate.basis}.{range(rate) ? ` ${range(rate)}.` : ""}</p>
        </details>
      </div>
      <div className="flex items-center gap-3">
        <span className={`text-sm font-bold ${rate.suppressed ? "text-slate-500" : "text-slate-900"}`}>{text}</span>
        <Bar rate={rate.rate} suppressed={rate.suppressed} />
      </div>
    </li>
  );
}

export function RateList({ title, rates }) {
  return (
    <div>
      <h4 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-slate-500">{title}</h4>
      <ul aria-label={title}>
        {rates.map((rate) => (
          <RateRow key={rate.label} rate={rate} />
        ))}
      </ul>
    </div>
  );
}
