import { useEffect, useRef, useState } from "react";

function useCountUp(target, duration = 900) {
  const [display, setDisplay] = useState(0);
  const raf = useRef(null);
  const prev = useRef(0);

  useEffect(() => {
    const end = Number(target);
    if (!Number.isFinite(end)) return;

    const start = prev.current;
    prev.current = end;
    const diff = end - start;
    if (diff === 0) return;

    const startTime = performance.now();

    function tick(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(start + diff * eased));
      if (progress < 1) {
        raf.current = requestAnimationFrame(tick);
      }
    }

    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target, duration]);

  return display;
}

export function AdminStatCard({ label, value, accent = "blue", helper }) {
  const accentClass =
    accent === "cyan"
      ? "from-cyan-500 to-blue-600"
      : accent === "indigo"
        ? "from-indigo-500 to-blue-700"
        : "from-blue-500 to-sky-500";

  const numeric = Number.isFinite(Number(value));
  const animated = useCountUp(numeric ? Number(value) : 0);

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-blue-100 bg-white bg-linear-to-br from-white via-blue-50/40 to-sky-50/50 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div
        className={`pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-linear-to-br ${accentClass} opacity-15 blur-2xl transition-opacity group-hover:opacity-25`}
        aria-hidden="true"
      />
      <div className="relative text-xs font-semibold uppercase tracking-wide text-(--muted)">
        {label}
      </div>
      <div className="relative mt-2 text-3xl font-semibold text-(--text)">
        {value == null ? "—" : numeric ? animated : value}
      </div>
      <div className="relative mt-2 text-xs text-slate-500">{helper}</div>
      <div
        className={`pointer-events-none absolute bottom-0 left-0 right-0 h-1 bg-linear-to-r ${accentClass} opacity-90`}
        aria-hidden="true"
      />
    </div>
  );
}
