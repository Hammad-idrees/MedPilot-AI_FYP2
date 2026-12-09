import { NavLink } from "react-router-dom";

const linkClass = ({ isActive }, activeTint) =>
  [
    "flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
    isActive ? activeTint : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  ].join(" ");

const items = [
  {
    to: "/dashboard/doctor",
    label: "Home",
    active: "bg-blue-50 text-blue-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="7" />
        <rect x="14" y="3" width="7" height="7" />
        <rect x="3" y="14" width="7" height="7" />
        <rect x="14" y="14" width="7" height="7" />
      </svg>
    ),
  },
  {
    to: "/doctor/patients/assigned",
    label: "Assigned patients",
    active: "bg-blue-50 text-blue-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    to: "/doctor/clinical-support",
    label: "Clinical support",
    active: "bg-blue-50 text-blue-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 12h6" />
        <path d="M12 9v6" />
        <path d="M4 4h16v16H4z" />
      </svg>
    ),
  },
  {
    to: "/doctor/medication-safety",
    label: "Med safety",
    active: "bg-blue-50 text-blue-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
    ),
  },
  {
    to: "/doctor/xray-analysis",
    label: "X-ray Analysis",
    active: "bg-indigo-50 text-indigo-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
  {
    to: "/doctor/predictive-analytics",
    label: "Predictive Analytics",
    active: "bg-violet-50 text-violet-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
    ),
  },
  {
    to: "/doctor/interview",
    label: "Interview",
    active: "bg-rose-50 text-rose-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h8M8 14h5m-9 6l3-3h11a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v14z" />
      </svg>
    ),
  },
  {
    to: "/doctor/calculators",
    label: "Calculators",
    active: "bg-sky-50 text-sky-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <path d="M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    to: "/doctor/guidelines",
    label: "Guidelines",
    active: "bg-emerald-50 text-emerald-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    ),
  },
  {
    to: "/doctor/literature",
    label: "Literature",
    active: "bg-amber-50 text-amber-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M21 21l-4.3-4.3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    to: "/doctor/disease-radar",
    label: "Disease radar",
    active: "bg-sky-50 text-sky-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <path d="M12 12l6-6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    to: "/doctor/patient-profile",
    label: "Patient Profile",
    active: "bg-teal-50 text-teal-800",
    icon: (
      <svg className="h-4 w-4 shrink-0 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
];

/**
 * @param {"row" | "column"} variant
 * @param {() => void} [onNavigate] — close mobile menu after navigation
 */
export function DoctorNavLinks({ variant = "row", onNavigate }) {
  const isColumn = variant === "column";
  return (
    <>
      {items.map(({ to, label, active, icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/dashboard/doctor"}
          onClick={onNavigate}
          className={(props) =>
            [
              linkClass(props, active),
              isColumn ? "w-full justify-start" : "gap-1.5 px-3.5 py-2",
            ].join(" ")
          }
        >
          <span aria-hidden="true" className="inline-flex shrink-0">
            {icon}
          </span>
          {label}
        </NavLink>
      ))}
    </>
  );
}
