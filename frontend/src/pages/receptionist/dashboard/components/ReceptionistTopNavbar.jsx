import { Link, NavLink, useLocation } from "react-router-dom";
import { useRef } from "react";
import { ReceptionistSupportTicker } from "./ReceptionistSupportTicker";
import logoSrc from "../../../../assets/MedpilotAi_logo.jpg";

function getInitials(fullName) {
  if (!fullName) return "RP";
  return fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

const navLinkClass = ({ isActive }) =>
  `flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive
      ? "bg-blue-50 text-blue-800"
      : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
  }`;

const PATIENT_BASE = "/receptionist/patients";

function usePatientSectionActive() {
  const { pathname } = useLocation();
  return pathname.startsWith(PATIENT_BASE);
}

function PatientsMenu({ className = "" }) {
  const detailsRef = useRef(null);
  const patientSectionActive = usePatientSectionActive();

  const closeMenu = () => {
    detailsRef.current?.removeAttribute("open");
  };

  const dropItemClass = ({ isActive }) =>
    `flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
      isActive ? "bg-blue-50 text-blue-800" : "text-slate-700 hover:bg-slate-50"
    }`;

  return (
    <details
      ref={detailsRef}
      className={`group relative ${className}`}
      data-receptionist-patients-menu
    >
      <summary
        className={[
          "flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors marker:content-none",
          "[&::-webkit-details-marker]:hidden",
          patientSectionActive
            ? "bg-blue-50 text-blue-800"
            : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
          "group-open:bg-blue-50 group-open:text-blue-800",
        ].join(" ")}
      >
        <svg
          className="h-3.5 w-3.5 opacity-70"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
        Patients
        <svg
          className="h-3 w-3 opacity-60 transition group-open:rotate-180"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <polyline points="6,9 12,15 18,9" />
        </svg>
      </summary>
      <div
        className="absolute left-0 z-40 mt-1.5 min-w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        style={{ boxShadow: "0 10px 40px rgba(0,0,0,0.12)" }}
      >
        <div className="border-b border-slate-100 px-3 py-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Patient operations
          </div>
          <div className="text-xs text-slate-500">
            Add, edit, assign, or remove patient records
          </div>
        </div>
        <div className="p-1">
          <NavLink
            to={`${PATIENT_BASE}/create`}
            className={dropItemClass}
            onClick={closeMenu}
          >
            <svg className="h-4 w-4 shrink-0 opacity-70" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add patient
          </NavLink>

          <NavLink
            to={`${PATIENT_BASE}/edit/search`}
            className={dropItemClass}
            onClick={closeMenu}
          >
            <svg className="h-4 w-4 shrink-0 opacity-70" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5" />
              <path d="M17.586 3.586a2 2 0 112.828 2.828L11.828 15 9 15v-2.828l8.586-8.586z" />
            </svg>
            Edit patient
          </NavLink>

          <NavLink
            to={`${PATIENT_BASE}/assign`}
            className={dropItemClass}
            onClick={closeMenu}
          >
            <svg className="h-4 w-4 shrink-0 opacity-70" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            Assign to doctor
          </NavLink>

          <NavLink
            to={`${PATIENT_BASE}/delete`}
            className={dropItemClass}
            onClick={closeMenu}
          >
            <svg className="h-4 w-4 shrink-0 opacity-70" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
            Delete patient
          </NavLink>
        </div>
      </div>
    </details>
  );
}

export function ReceptionistTopNavbar({ user, onLogout }) {
  const initials = getInitials(user?.fullName);

  return (
    <header className="sticky top-0 z-20">
      <ReceptionistSupportTicker />

      <div
        className="flex items-center justify-between gap-3 px-4 md:px-10"
        style={{
          background: "white",
          borderBottom: "1px solid #e2e8f0",
          minHeight: "64px",
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
        }}
      >
        <Link
          to="/dashboard/receptionist"
          className="flex shrink-0 items-center gap-2.5 no-underline"
        >
          <img
            src={logoSrc}
            alt="MedPilot AI logo"
            className="h-10.5 w-auto rounded-xl object-contain"
          />
          <div className="leading-tight">
            <div className="text-sm font-bold" style={{ color: "#0c1a2e" }}>
              MedPilot AI
            </div>
            <div
              className="text-[10.5px] font-medium"
              style={{ color: "#64748b" }}
            >
              Receptionist Portal
            </div>
          </div>
        </Link>

        <nav className="mx-auto hidden flex-1 items-center justify-center gap-2 md:flex">
          <NavLink to="/dashboard/receptionist" className={navLinkClass}>
            <svg
              className="h-3.5 w-3.5 opacity-70"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
            </svg>
            Dashboard
          </NavLink>

          <div
            className="hidden h-8 w-px bg-slate-200 md:block"
            aria-hidden="true"
          />

          <PatientsMenu />

          <div
            className="hidden h-8 w-px bg-slate-200 md:block"
            aria-hidden="true"
          />

          <NavLink to="/receptionist/ocr" className={navLinkClass}>
            <svg
              className="h-3.5 w-3.5 opacity-70"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Report OCR
          </NavLink>
        </nav>

        <details className="relative shrink-0">
          <summary
            className="flex cursor-pointer list-none items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 transition-all"
            style={{
              background: "white",
              border: "1px solid #e2e8f0",
            }}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-linear-to-br from-[#2563EB] to-[#0EA5E9] text-xs font-bold text-white shadow-sm">
              {initials}
            </div>
            <div className="hidden text-left leading-tight sm:block">
              <div
                className="max-w-[120px] truncate text-[13px] font-semibold"
                style={{ color: "#0c1a2e" }}
              >
                {user?.fullName || "Receptionist"}
              </div>
              <div className="text-[10.5px]" style={{ color: "#64748b" }}>
                Receptionist
              </div>
            </div>
            <svg
              className="h-3.5 w-3.5"
              style={{ color: "#94a3b8" }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="6,9 12,15 18,9" />
            </svg>
          </summary>
          <div
            className="absolute right-0 top-12 z-30 w-52 rounded-xl p-2"
            style={{
              background: "white",
              border: "1px solid #e2e8f0",
              boxShadow: "0 8px 24px rgba(0,0,0,0.10)",
            }}
          >
            <div
              className="mb-1 px-3 py-2"
              style={{ borderBottom: "1px solid #f1f5f9" }}
            >
              <div
                className="text-sm font-semibold"
                style={{ color: "#0c1a2e" }}
              >
                {user?.fullName || "Receptionist"}
              </div>
              <div className="text-xs" style={{ color: "#64748b" }}>
                Receptionist account
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors"
              style={{ color: "#dc2626" }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.background = "#fef2f2")
              }
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16,17 21,12 16,7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              Logout
            </button>
          </div>
        </details>
      </div>

      <div className="border-t border-blue-100 bg-blue-50/70 px-3 py-2 md:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <NavLink
            to="/dashboard/receptionist"
            className={({ isActive }) =>
              `shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
                isActive ? "bg-white text-blue-800 shadow-sm" : "text-slate-600"
              }`
            }
          >
            Dashboard
          </NavLink>
          <PatientsMenu className="min-w-0 flex-1" />
          <NavLink
            to="/receptionist/ocr"
            className={({ isActive }) =>
              `shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
                isActive ? "bg-white text-blue-800 shadow-sm" : "text-slate-600"
              }`
            }
          >
            Report OCR
          </NavLink>
        </div>
      </div>
    </header>
  );
}
