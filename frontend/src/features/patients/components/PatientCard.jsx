import { motion } from "framer-motion";
import { ChevronRight, Droplets, Phone, VenetianMask } from "lucide-react";

function getInitials(name) {
  return (name || "P")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

const BLOOD_COLORS = {
  "A+": "bg-red-50 text-red-700 ring-red-200",
  "A-": "bg-red-50 text-red-600 ring-red-200",
  "B+": "bg-orange-50 text-orange-700 ring-orange-200",
  "B-": "bg-orange-50 text-orange-600 ring-orange-200",
  "O+": "bg-blue-50 text-blue-700 ring-blue-200",
  "O-": "bg-blue-50 text-blue-600 ring-blue-200",
  "AB+": "bg-violet-50 text-violet-700 ring-violet-200",
  "AB-": "bg-violet-50 text-violet-600 ring-violet-200",
};

function calcAge(dob) {
  if (!dob) return null;
  const diff = Date.now() - new Date(dob).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
}

export function PatientCard({ patient, onClick, isSelected }) {
  const initials = getInitials(patient.fullName);
  const age = calcAge(patient.dateOfBirth);
  const bloodClass = BLOOD_COLORS[patient.bloodGroup] ?? "bg-slate-50 text-slate-600 ring-slate-200";
  const genderLabel = patient.gender === "MALE" ? "Male" : patient.gender === "FEMALE" ? "Female" : "—";

  return (
    <motion.button
      type="button"
      onClick={onClick}
      layout
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.99 }}
      transition={{ type: "spring", stiffness: 380, damping: 24 }}
      className={[
        "relative w-full overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition-shadow",
        isSelected
          ? "border-blue-500 shadow-md shadow-blue-100 ring-2 ring-blue-500/15"
          : "border-slate-200 hover:border-blue-300 hover:shadow-md hover:shadow-slate-100",
      ].join(" ")}
    >
      {/* Selected indicator bar */}
      <span
        className={[
          "absolute inset-y-0 left-0 w-1 transition-all duration-300",
          isSelected
            ? "bg-gradient-to-b from-blue-500 to-indigo-500"
            : "bg-transparent",
        ].join(" ")}
      />

      <div className="p-4 pl-5">
        {/* Top row — avatar + name + blood group */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* Avatar */}
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-500 text-sm font-bold text-white shadow-sm shadow-blue-200">
              {initials}
            </div>
            <div>
              <p className="text-[14px] font-bold text-slate-800 leading-tight">
                {patient.fullName}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 font-mono">
                #{patient.id}
              </p>
            </div>
          </div>

          {/* Blood group badge */}
          {patient.bloodGroup && (
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ring-1 ${bloodClass}`}
            >
              <Droplets size={11} />
              {patient.bloodGroup}
            </span>
          )}
        </div>

        {/* Info chips row */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          {age != null && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
              {age} yrs
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
            <VenetianMask size={11} />
            {genderLabel}
          </span>
          {patient.phoneNumber && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
              <Phone size={11} />
              {patient.phoneNumber}
            </span>
          )}
          {patient.allergies?.trim() && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
              ⚠ Allergies
            </span>
          )}
        </div>

        {/* Footer */}
        <div className="mt-3.5 flex items-center justify-end">
          <span
            className={[
              "inline-flex items-center gap-1 text-[12px] font-semibold transition-colors",
              isSelected ? "text-blue-600" : "text-slate-500 group-hover:text-blue-500",
            ].join(" ")}
          >
            {isSelected ? "Close details" : "View details"}
            <ChevronRight
              size={14}
              className={`transition-transform duration-300 ${isSelected ? "rotate-90" : ""}`}
            />
          </span>
        </div>
      </div>
    </motion.button>
  );
}
