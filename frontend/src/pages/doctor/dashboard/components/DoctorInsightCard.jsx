import { motion as Motion } from "framer-motion";

function IconClinical() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 3v18h18"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 16l4-4 4 4 6-8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9" cy="10" r="1" fill="currentColor" />
    </svg>
  );
}

export function DoctorInsightCard() {
  return (
    <Motion.div
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 420, damping: 22 }}
      className="h-full min-h-0"
    >
      <div className="group relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-indigo-100 bg-white bg-linear-to-br from-white via-indigo-50/30 to-blue-50/50 p-5 shadow-sm transition-shadow duration-200 hover:shadow-md sm:p-6">
        <div
          className="pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full bg-indigo-300/40 opacity-50 blur-2xl transition-opacity duration-300 group-hover:opacity-70"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-4 -left-4 h-32 w-32 rounded-full bg-sky-200/50 opacity-60 blur-2xl transition-opacity duration-300 group-hover:opacity-80"
          aria-hidden="true"
        />

        <div className="relative flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Clinical focus
            </p>
            <p className="mt-2 bg-linear-to-r from-[#1E40AF] via-[#2563EB] to-[#0EA5E9] bg-clip-text text-2xl font-bold tabular-nums text-transparent sm:text-3xl md:text-[2rem]">
              98%
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Weekly care-quality adherence based on completed reviews.
            </p>
          </div>
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-[#1E40AF] to-[#2563EB] text-white shadow-md ring-2 ring-white/50 transition-transform duration-200 group-hover:scale-105 sm:h-14 sm:w-14">
            <IconClinical />
          </div>
        </div>

        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 h-1 origin-left scale-x-[0.35] rounded-b-2xl bg-linear-to-r from-indigo-500 via-blue-600 to-sky-500 opacity-90 transition-transform duration-300 group-hover:scale-x-100"
          aria-hidden="true"
        />
      </div>
    </Motion.div>
  );
}
