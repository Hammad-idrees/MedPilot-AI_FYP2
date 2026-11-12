import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { HeartPulse, ShieldCheck, RefreshCw } from "lucide-react";

export function ClinicalHeader({ onRefresh, loadingPatients, patientId }) {
  const medSafetyTo = patientId
    ? `/doctor/medication-safety?patient=${encodeURIComponent(patientId)}`
    : "/doctor/medication-safety";

  return (
    <motion.div
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="relative overflow-hidden rounded-2xl bg-linear-to-r from-blue-700 via-blue-600 to-indigo-600 px-7 py-6 shadow-lg shadow-blue-500/20"
    >
      {/* Decorative blobs */}
      <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-white/5 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-10 left-1/3 h-40 w-40 rounded-full bg-indigo-500/20 blur-2xl" />

      <div className="relative flex flex-wrap items-start justify-between gap-4">
        {/* Left — icon + text */}
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
            <HeartPulse size={23} />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
              Clinical AI · Differential Engine
            </p>
            <h1 className="mt-0.5 text-xl font-extrabold leading-tight text-white">
              Differential Diagnosis Assistant
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-blue-100/80">
              Describe the presentation, attach lab reports if you wish, and get a
              ranked differential with reasoning, red flags, tests and a management plan.
            </p>
          </div>
        </div>

        {/* Right — action buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to={medSafetyTo}
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/20 transition-all hover:bg-white/20"
          >
            <ShieldCheck size={16} />
            Medication Safety &amp; Rx
          </Link>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingPatients}
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/20 transition-all hover:bg-white/20 disabled:opacity-60"
          >
            <RefreshCw size={15} className={loadingPatients ? "animate-spin" : ""} />
            {loadingPatients ? "Loading…" : "Refresh patients"}
          </button>
        </div>
      </div>
    </motion.div>
  );
}
