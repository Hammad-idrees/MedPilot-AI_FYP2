import { motion, AnimatePresence } from "framer-motion";
import {
  Phone, CalendarDays, VenetianMask, Droplets,
  AlertTriangle, Activity, UserCheck, Clock,
  ClipboardList
} from "lucide-react";

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

function calcAge(dob) {
  if (!dob) return null;
  return Math.floor((Date.now() - new Date(dob).getTime()) / (1000 * 60 * 60 * 24 * 365.25));
}

function getInitials(name) {
  return (name || "P")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

/* ── Single field row ── */
function Field({ icon: Icon, label, value, highlight }) {
  return (
    <div
      className={[
        "rounded-xl border p-3 transition-colors",
        highlight
          ? "border-amber-200 bg-amber-50"
          : "border-slate-100 bg-slate-50/60 hover:bg-slate-50",
      ].join(" ")}
    >
      <div className="flex items-center gap-1.5">
        {Icon && (
          <Icon
            size={13}
            className={highlight ? "text-amber-500" : "text-slate-500"}
          />
        )}
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          {label}
        </span>
      </div>
      <div
        className={[
          "mt-1 text-[13px] font-semibold break-words",
          highlight ? "text-amber-800" : "text-slate-800",
        ].join(" ")}
      >
        {value || "—"}
      </div>
    </div>
  );
}

/* ── Empty / prompt state ── */
function EmptyState() {
  return (
    <motion.div
      key="empty"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.3 }}
      className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center shadow-sm"
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-400">
        <ClipboardList size={26} />
      </div>
      <div>
        <p className="text-sm font-bold text-slate-600">No patient selected</p>
        <p className="mt-1 text-xs text-slate-500">
          Click a patient card on the left to view their full clinical record.
        </p>
      </div>
    </motion.div>
  );
}

/* ── Main panel ── */
export function PatientDetailsPanel({ patient }) {
  return (
    <AnimatePresence mode="wait">
      {!patient ? (
        <EmptyState key="empty" />
      ) : (
        <motion.div
          key={patient.id}
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ type: "spring", stiffness: 300, damping: 28 }}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
          {/* Hero header */}
          <div className="relative overflow-hidden bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-700 px-6 py-6">
            {/* Decorative blobs */}
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/5 blur-2xl" />
            <div className="pointer-events-none absolute -bottom-8 left-1/3 h-32 w-32 rounded-full bg-indigo-500/20 blur-2xl" />

            <div className="relative flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                {/* Avatar */}
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-lg font-extrabold text-white ring-2 ring-white/20 backdrop-blur-sm">
                  {getInitials(patient.fullName)}
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
                    Patient Record
                  </p>
                  <h3 className="text-lg font-extrabold leading-tight text-white">
                    {patient.fullName}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-blue-200">
                    ID #{patient.id}
                  </p>
                </div>
              </div>

              {/* Blood group */}
              {patient.bloodGroup && (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-sm font-bold text-white ring-1 ring-white/20 backdrop-blur-sm">
                  <Droplets size={14} />
                  {patient.bloodGroup}
                </span>
              )}
            </div>

            {/* Quick stats strip */}
            <div className="relative mt-5 flex flex-wrap gap-3">
              {calcAge(patient.dateOfBirth) != null && (
                <div className="rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm">
                  {calcAge(patient.dateOfBirth)} yrs
                </div>
              )}
              {patient.gender && (
                <div className="rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm">
                  {patient.gender.charAt(0) + patient.gender.slice(1).toLowerCase()}
                </div>
              )}
              {patient.cnic && (
                <div className="rounded-lg bg-white/10 px-3 py-1.5 font-mono text-[11px] font-medium text-white/80 backdrop-blur-sm">
                  {patient.cnic}
                </div>
              )}
            </div>
          </div>

          {/* Fields grid */}
          <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
            <Field icon={Phone}        label="Phone"        value={patient.phoneNumber} />
            <Field icon={CalendarDays} label="Date of Birth" value={formatDate(patient.dateOfBirth)} />
            <Field icon={VenetianMask} label="Gender"        value={patient.gender ? patient.gender.charAt(0) + patient.gender.slice(1).toLowerCase() : null} />
            <Field icon={Droplets}     label="Blood Group"   value={patient.bloodGroup} />
            <Field
              icon={AlertTriangle}
              label="Allergies"
              value={patient.allergies?.trim() || "None reported"}
              highlight={!!patient.allergies?.trim()}
            />
            <Field
              icon={Activity}
              label="Chronic Conditions"
              value={patient.chronicDiseases?.trim() || "None reported"}
              highlight={!!patient.chronicDiseases?.trim()}
            />
            <Field icon={UserCheck} label="Assigned Doctor ID" value={patient.assignedDoctorId ? `#${patient.assignedDoctorId}` : null} />
            <Field icon={Clock}     label="Registered"         value={formatDate(patient.createdAt)} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
