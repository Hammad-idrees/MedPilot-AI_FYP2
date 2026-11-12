import { useEffect, useState } from "react";

const TIPS = [
  "Always verify allergy history before prescribing a new antibiotic.",
  "Renal dosing adjustment is required for GFR < 30 mL/min.",
  "Document the indication alongside every new prescription.",
  "Polypharmacy risk increases significantly beyond 5 concurrent medications.",
  "A focused 30-second medication reconciliation prevents most ADEs.",
  "When in doubt, ask the patient what medications they actually take — not what was prescribed.",
  "Beta-blockers should not be abruptly stopped in cardiac patients.",
  "Always rule out drug-induced causes before adding a new drug to treat a side effect.",
];

function getGreeting(hour) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function useLiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function useRotatingTip(intervalMs = 10000) {
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * TIPS.length));
  useEffect(() => {
    const id = setInterval(() => setIdx((i) => (i + 1) % TIPS.length), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return TIPS[idx];
}

export function DoctorGreetingBar({ userName }) {
  const now = useLiveClock();
  const tip = useRotatingTip();

  const hour = now.getHours();
  const greeting = getGreeting(hour);

  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const dateStr = now.toLocaleDateString([], { weekday: "long", year: "numeric", month: "long", day: "numeric" });

  const first = (() => {
    const parts = (userName || "Doctor")
      .split(" ")
      .filter(Boolean)
      .filter((p) => !/^dr\.?$/i.test(p));
    return parts[0] || "Doctor";
  })();

  return (
    <div className="space-y-4 rounded-2xl border border-blue-100 bg-linear-to-r from-white via-blue-50/40 to-sky-50/60 px-4 py-4 shadow-sm sm:px-6 lg:flex lg:items-stretch lg:justify-between lg:gap-4 lg:space-y-0">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between lg:contents">
        {/* Greeting */}
        <div className="flex min-w-0 items-center gap-3 lg:order-1 lg:flex-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-base text-white shadow-sm shadow-blue-200 sm:h-10 sm:w-10 sm:text-lg">
            {hour < 12 ? "☀️" : hour < 17 ? "🌤️" : "🌙"}
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-blue-600 sm:text-[11px]">
              <span className="hidden sm:inline">{dateStr}</span>
              <span className="sm:hidden">
                {now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
              </span>
            </div>
            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">
              {greeting}, Dr. {first}
            </h2>
          </div>
        </div>

        {/* Clock */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/60 pt-3 sm:flex-col sm:items-end sm:justify-center sm:border-0 sm:pt-0 lg:order-3 lg:w-36">
          <span className="font-mono text-xl font-bold tabular-nums leading-none text-slate-800 sm:text-2xl">
            {timeStr}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Local time
          </span>
        </div>
      </div>

      {/* Clinical tip */}
      <div className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2 lg:order-2 lg:max-w-md lg:flex-1 xl:max-w-xl">
        <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
        </svg>
        <div className="min-w-0">
          <span className="text-[9px] font-bold uppercase tracking-widest text-amber-600">
            Clinical tip
          </span>
          <p className="text-xs leading-relaxed text-amber-900">{tip}</p>
        </div>
      </div>
    </div>
  );
}
