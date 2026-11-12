import { Check } from "lucide-react";

const STEPS = [
  { n: 1, label: "Prescription Entry", short: "Entry"    },
  { n: 2, label: "Safety Check",       short: "Safety"   },
  { n: 3, label: "Dosage Review",      short: "Dosage"   },
  { n: 4, label: "Generate Rx",        short: "Generate" },
];

export function StepIndicator({ current }) {
  return (
    <div className="flex items-center gap-0">
      {STEPS.map((s, i) => {
        const done    = current > s.n;
        const active  = current === s.n;
        const pending = current < s.n;

        return (
          <div key={s.n} className="flex items-center">
            {/* Connector line */}
            {i > 0 && (
              <div
                className={`h-0.5 w-6 transition-colors md:w-12 ${
                  done ? "bg-white/60" : "bg-white/20"
                }`}
              />
            )}

            <div className="flex flex-col items-center gap-1.5">
              {/* Circle */}
              <div
                className={[
                  "flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold transition-all",
                  done    ? "bg-white/90 text-blue-700 shadow-sm"                         : "",
                  active  ? "bg-white text-blue-700 shadow-md ring-4 ring-white/25"       : "",
                  pending ? "bg-white/15 text-white/70 ring-1 ring-white/20"              : "",
                ].join(" ")}
              >
                {done ? <Check size={14} strokeWidth={3} /> : s.n}
              </div>

              {/* Label */}
              <span
                className={[
                  "hidden text-[10px] font-bold md:block transition-colors",
                  active  ? "text-white"     : "",
                  done    ? "text-white/70"  : "",
                  pending ? "text-white/35"  : "",
                ].join(" ")}
              >
                {s.short}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
