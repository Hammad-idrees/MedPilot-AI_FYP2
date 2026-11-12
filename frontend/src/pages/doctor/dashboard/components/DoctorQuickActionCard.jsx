import { Link } from "react-router-dom";
import { motion as Motion } from "framer-motion";

function IconPatients() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="2" />
      <path
        d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconHome() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="7" height="7" stroke="currentColor" strokeWidth="2" />
      <rect x="14" y="3" width="7" height="7" stroke="currentColor" strokeWidth="2" />
      <rect x="3" y="14" width="7" height="7" stroke="currentColor" strokeWidth="2" />
      <rect x="14" y="14" width="7" height="7" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function IconXray() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconMedSafety() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconArrow() {
  return (
    <svg
      className="h-5 w-5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 12h14M13 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconPredictive() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ICONS = { patients: IconPatients, home: IconHome, medSafety: IconMedSafety, xray: IconXray, predictive: IconPredictive };

/** When true, strong blue gradient appears only on hover (rest state matches the other card). */
export function DoctorQuickActionCard({
  title,
  description,
  to,
  meta,
  icon = "home",
  elevateOnHover = false,
}) {
  const Icon = ICONS[icon] || ICONS.home;

  const base =
    "group relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-all duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2";

  const linkClass = elevateOnHover
    ? `${base} hover:border-blue-600/40 hover:bg-linear-to-br hover:from-[#2563EB] hover:via-[#2563EB] hover:to-[#1d4ed8] hover:shadow-lg hover:shadow-blue-500/25`
    : `${base} hover:border-blue-300 hover:bg-linear-to-br hover:from-white hover:to-blue-50/80 hover:shadow-md`;

  const iconWrap = elevateOnHover
    ? "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 shadow-inner ring-1 ring-blue-100/80 transition duration-200 group-hover:scale-105 group-hover:bg-white/20 group-hover:text-white group-hover:ring-white/30"
    : "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 shadow-inner ring-1 ring-blue-100/80 transition duration-200 group-hover:scale-105 group-hover:bg-blue-100 group-hover:text-blue-800";

  const titleClass = elevateOnHover
    ? "text-base font-bold tracking-tight text-slate-900 transition-colors duration-200 group-hover:text-white"
    : "text-base font-bold tracking-tight text-slate-900";

  const descClass = elevateOnHover
    ? "mt-1.5 text-sm leading-relaxed text-slate-600 transition-colors duration-200 group-hover:text-blue-50/95"
    : "mt-1.5 text-sm leading-relaxed text-slate-600 group-hover:text-slate-700";

  const arrowClass = elevateOnHover
    ? "text-slate-500 transition-colors duration-200 group-hover:text-white"
    : "text-slate-500 group-hover:text-blue-600";

  const metaClass = elevateOnHover
    ? "mt-4 inline-flex rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-800 ring-1 ring-blue-100/80 transition duration-200 group-hover:bg-white/15 group-hover:text-white group-hover:ring-white/20"
    : "mt-4 inline-flex rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-800 ring-1 ring-blue-100/80 transition group-hover:bg-blue-100/90";

  const bottomLine = elevateOnHover
    ? "from-white/50 to-sky-200/90"
    : "from-blue-400 to-indigo-600";

  return (
    <Motion.div
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.99 }}
      transition={{ type: "spring", stiffness: 420, damping: 22 }}
      className="h-full min-h-0"
    >
      <Link to={to} className={linkClass}>
        {elevateOnHover ? (
          <div
            className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/20 blur-2xl opacity-0 transition-opacity duration-300 group-hover:opacity-100"
            aria-hidden="true"
          />
        ) : null}

        <div
          className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
          style={{ background: "rgba(59, 130, 246, 0.14)" }}
          aria-hidden="true"
        />

        <div
          className={`pointer-events-none absolute bottom-0 left-0 right-0 h-0.5 origin-left scale-x-0 bg-linear-to-r ${bottomLine} transition-transform duration-300 group-hover:scale-x-100`}
          aria-hidden="true"
        />

        <div className="relative flex items-start gap-4">
          <div className={iconWrap}>
            <Icon />
          </div>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className={titleClass}>{title}</h3>
                <p className={descClass}>{description}</p>
              </div>
              <span className={`pt-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 ${arrowClass}`}>
                <IconArrow />
              </span>
            </div>
            {meta ? <div className={metaClass}>{meta}</div> : null}
          </div>
        </div>
      </Link>
    </Motion.div>
  );
}
