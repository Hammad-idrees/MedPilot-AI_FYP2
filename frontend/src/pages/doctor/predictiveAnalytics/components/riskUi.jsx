import { CATEGORY_META, percent } from "./riskFormat";

export function CategoryBadge({ category }) {
  const { label, pill } = CATEGORY_META[category] || CATEGORY_META.unknown;
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ${pill}`}>{label}</span>;
}

// A bar for the score, with a tick marking how common the condition was in the training data.
export function ScoreBar({ probability, prevalence, category }) {
  const { bar } = CATEGORY_META[category] || CATEGORY_META.unknown;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-extrabold text-slate-900">{percent(probability)}</span>
        <span className="text-[10px] font-semibold text-slate-500">tick = {percent(prevalence)} of training patients</span>
      </div>
      <div
        role="meter"
        aria-label="Risk score"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(probability * 100)}
        aria-valuetext={percent(probability)}
        className="relative mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100"
      >
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(2, probability * 100)}%` }} />
        <div className="absolute inset-y-0 w-0.5 bg-slate-500/60" style={{ left: `${prevalence * 100}%` }} />
      </div>
    </div>
  );
}

// What pushed the score up or down. Bar length is relative to the strongest driver.
export function DriverBars({ drivers }) {
  if (!drivers?.length) return null;
  const strongest = Math.max(...drivers.map((d) => Math.abs(d.contribution)));

  return (
    <ul className="space-y-1.5" aria-label="What influenced this score">
      {drivers.map((driver) => {
        const up = driver.direction === "increases";
        return (
          <li key={driver.feature} className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate font-semibold text-slate-700">
              {driver.label}
              {typeof driver.value === "number" && ![0, 1].includes(driver.value) ? <span className="ml-1 font-normal text-slate-500">{driver.value}</span> : null}
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-slate-100">
              <span
                className={`block h-full rounded-full ${up ? "bg-red-400" : "bg-emerald-400"}`}
                style={{ width: `${Math.max(6, (Math.abs(driver.contribution) / strongest) * 100)}%` }}
              />
            </span>
            <span className={`w-16 text-right font-bold ${up ? "text-red-600" : "text-emerald-600"}`}>{up ? "raises" : "lowers"}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function Panel({ id, title, action, children }) {
  return (
    <section id={id} tabIndex={id ? -1 : undefined} className="rounded-2xl border border-slate-200 bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-300">
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <h3 className="text-sm font-bold text-slate-800">{title}</h3>
          {action}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
