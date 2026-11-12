import { useMemo } from "react";
import { motion as Motion } from "framer-motion";
import { Users, AlertTriangle, Activity, CalendarDays } from "lucide-react";

function calculateAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

/* ─── Tile palette — all tones pulled from the system's blue/slate family ─── */
const TILE_VARIANTS = {
  // Total assigned — primary blue
  blue: {
    wrap: "bg-white border-[#E5E7EB]",
    iconWrap: "bg-[#EFF6FF] text-[#2563EB]",
    value: "text-[#1F2937]",
    label: "text-[#6B7280]",
    sublabel: "text-[#6B7280]",
    bar: "bg-[#2563EB]",
    barBg: "bg-[#EFF6FF]",
  },
  // Known allergies — soft amber-slate (muted warning tone)
  amber: {
    wrap: "bg-white border-[#E5E7EB]",
    iconWrap: "bg-[#FFFBEB] text-[#D97706]",
    value: "text-[#1F2937]",
    label: "text-[#6B7280]",
    sublabel: "text-[#6B7280]",
    bar: "bg-[#D97706]",
    barBg: "bg-[#FEF3C7]",
  },
  // Chronic conditions — soft slate-indigo
  rose: {
    wrap: "bg-white border-[#E5E7EB]",
    iconWrap: "bg-[#EEF2FF] text-[#4F46E5]",
    value: "text-[#1F2937]",
    label: "text-[#6B7280]",
    sublabel: "text-[#6B7280]",
    bar: "bg-[#4F46E5]",
    barBg: "bg-[#EEF2FF]",
  },
  // Avg. age — sky / info tone
  emerald: {
    wrap: "bg-white border-[#E5E7EB]",
    iconWrap: "bg-[#F0F9FF] text-[#0EA5E9]",
    value: "text-[#1F2937]",
    label: "text-[#6B7280]",
    sublabel: "text-[#6B7280]",
    bar: "bg-[#0EA5E9]",
    barBg: "bg-[#E0F2FE]",
  },
};

function KpiTile({ icon, label, value, sublabel, accent = "blue", fraction = null }) {
  const t = TILE_VARIANTS[accent] || TILE_VARIANTS.blue;
  const pct = fraction != null ? Math.round(fraction * 100) : null;

  return (
    <Motion.div
      whileHover={{ y: -2, boxShadow: "0 8px 24px rgba(0,0,0,0.07)" }}
      transition={{ type: "spring", stiffness: 420, damping: 22 }}
      className={`relative flex items-start gap-2 overflow-hidden rounded-2xl border p-3 shadow-sm sm:gap-3 sm:p-4 ${t.wrap}`}
    >
      {/* Icon badge */}
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${t.iconWrap}`}
      >
        {icon}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className={`text-[10px] font-semibold uppercase tracking-widest ${t.label}`}>
          {label}
        </div>
        <div className={`mt-0.5 text-xl font-bold tabular-nums leading-tight sm:text-2xl ${t.value}`}>
          {value}
        </div>
        {sublabel && (
          <div className={`mt-0.5 text-[11px] ${t.sublabel}`}>{sublabel}</div>
        )}
        {pct != null && (
          <div className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${t.barBg}`}>
            <Motion.div
              className={`h-full rounded-full ${t.bar}`}
              initial={{ width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 0.8, delay: 0.2, ease: "easeOut" }}
            />
          </div>
        )}
      </div>
    </Motion.div>
  );
}

export function DoctorKpiStrip({ patients = [] }) {
  const stats = useMemo(() => {
    const total = patients.length;
    const withAllergies = patients.filter((p) => (p.allergies || "").trim()).length;
    const withChronic = patients.filter((p) => (p.chronicDiseases || "").trim()).length;
    const ages = patients.map((p) => calculateAge(p.dateOfBirth)).filter((a) => a != null);
    const avgAge = ages.length
      ? Math.round(ages.reduce((s, a) => s + a, 0) / ages.length)
      : null;
    return { total, withAllergies, withChronic, avgAge };
  }, [patients]);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
      <KpiTile
        accent="blue"
        icon={<Users size={18} />}
        label="Total assigned"
        value={stats.total}
        sublabel="active patients"
      />
      <KpiTile
        accent="amber"
        icon={<AlertTriangle size={18} />}
        label="Known allergies"
        value={stats.withAllergies}
        sublabel={
          stats.total
            ? `${Math.round((stats.withAllergies / stats.total) * 100)}% of patients`
            : "—"
        }
        fraction={stats.total ? stats.withAllergies / stats.total : null}
      />
      <KpiTile
        accent="rose"
        icon={<Activity size={18} />}
        label="Chronic conditions"
        value={stats.withChronic}
        sublabel={
          stats.total
            ? `${Math.round((stats.withChronic / stats.total) * 100)}% of patients`
            : "—"
        }
        fraction={stats.total ? stats.withChronic / stats.total : null}
      />
      <KpiTile
        accent="emerald"
        icon={<CalendarDays size={18} />}
        label="Avg. patient age"
        value={stats.avgAge != null ? `${stats.avgAge} yrs` : "—"}
        sublabel="across assigned list"
      />
    </div>
  );
}
