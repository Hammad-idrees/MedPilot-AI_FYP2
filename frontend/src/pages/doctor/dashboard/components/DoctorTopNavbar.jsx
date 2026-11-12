import { Link } from "react-router-dom";
import { DoctorSupportTicker } from "./DoctorSupportTicker";
import { DoctorNavLinks } from "./DoctorNavLinks";
import logoSrc from "../../../../assets/MedpilotAi_logo.jpg";
import { ChevronDown, LogOut, Menu, Settings } from "lucide-react";
import { AlertBell } from "../../../../features/alerts/components/AlertBell";

function getInitials(fullName) {
  if (!fullName) return "DR";
  return fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function closeDetailsFromEvent(e) {
  const details = e.currentTarget.closest("details");
  if (details) details.open = false;
}

export function DoctorTopNavbar({ user, onLogout }) {
  const initials = getInitials(user?.fullName);

  return (
    <header className="sticky top-0 z-20">
      <DoctorSupportTicker />

      <div
        className="flex min-h-14 items-center justify-between gap-2 px-4 py-2 sm:min-h-16 sm:gap-3 sm:px-6 md:px-10"
        style={{
          background: "white",
          borderBottom: "1px solid #e2e8f0",
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
        }}
      >
        <Link
          to="/dashboard/doctor"
          className="flex min-w-0 shrink items-center gap-1.5 no-underline sm:gap-2"
        >
          <img
            src={logoSrc}
            alt="MedPilot AI logo"
            className="h-9 w-auto shrink-0 rounded-lg object-contain sm:h-[42px] sm:rounded-xl"
          />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-xs font-bold sm:text-sm" style={{ color: "#0c1a2e" }}>
              MedPilot AI
            </div>
            <div className="hidden text-[10.5px] font-medium sm:block" style={{ color: "#64748b" }}>
              Doctor Portal
            </div>
          </div>
        </Link>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:gap-2 md:gap-3">
          {/* Desktop navigation */}
          <nav className="hidden min-w-0 flex-1 flex-wrap items-center justify-center gap-0.5 lg:flex xl:gap-1">
            <DoctorNavLinks variant="row" />
          </nav>

          {/* Tablet: compact horizontal scroll */}
          <nav className="hidden min-w-0 flex-1 overflow-x-auto md:flex lg:hidden">
            <div className="flex w-max items-center gap-0.5 pr-2">
              <DoctorNavLinks variant="row" />
            </div>
          </nav>

          <AlertBell />

          {/* Mobile menu */}
          <details className="relative md:hidden">
            <summary
              className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 [&::-webkit-details-marker]:hidden"
              aria-label="Open menu"
            >
              <Menu size={20} strokeWidth={2} />
            </summary>
            <div
              className="absolute right-0 top-12 z-40 max-h-[min(70vh,calc(100dvh-8rem))] w-[min(calc(100vw-1rem),20rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-2 shadow-xl"
              style={{ boxShadow: "0 12px 40px rgba(0,0,0,0.12)" }}
            >
              <div className="border-b border-slate-100 px-3 pb-2 pt-1">
                <p className="text-xs font-semibold text-slate-500">Navigate</p>
              </div>
              <div className="flex flex-col px-1.5 py-1">
                <DoctorNavLinks
                  variant="column"
                  onNavigate={(e) => closeDetailsFromEvent(e)}
                />
              </div>
            </div>
          </details>

          <details className="relative shrink-0 group">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2 shadow-sm transition-all hover:bg-slate-50 hover:shadow sm:gap-2.5 sm:py-1.5 sm:pl-1.5 sm:pr-3 [&::-webkit-details-marker]:hidden">
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                style={{
                  background: "linear-gradient(135deg, #2563EB, #0EA5E9)",
                }}
              >
                {initials}
              </div>

              <div className="hidden min-w-0 text-left leading-tight sm:block">
                <div className="max-w-[100px] truncate text-[13px] font-semibold md:max-w-[120px]" style={{ color: "#0c1a2e" }}>
                  {user?.fullName || "Doctor"}
                </div>
                <div className="text-[10.5px]" style={{ color: "#64748b" }}>
                  Doctor
                </div>
              </div>

              <ChevronDown
                size={16}
                className="hidden shrink-0 text-slate-500 transition-transform duration-300 group-open:-rotate-180 sm:block"
              />
            </summary>

            <div
              className="absolute right-0 top-12 z-40 w-[min(calc(100vw-1rem),14rem)] rounded-xl p-2 sm:w-52"
              style={{
                background: "white",
                border: "1px solid #e2e8f0",
                boxShadow: "0 8px 24px rgba(0,0,0,0.10)",
              }}
            >
              <div className="mb-1 px-3 py-2" style={{ borderBottom: "1px solid #f1f5f9" }}>
                <div className="text-sm font-semibold" style={{ color: "#0c1a2e" }}>
                  {user?.fullName || "Doctor"}
                </div>
                <div className="text-xs" style={{ color: "#64748b" }}>
                  Doctor account
                </div>
              </div>

              <Link
                to="/doctor/account"
                onClick={(e) => closeDetailsFromEvent(e)}
                className="group/acct flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-blue-600"
              >
                <Settings size={16} className="text-slate-500 transition-transform group-hover/acct:rotate-90" />
                Account settings
              </Link>

              <button
                type="button"
                onClick={(e) => {
                  const d = e.currentTarget.closest("details");
                  if (d) d.open = false;
                  onLogout?.();
                }}
                className="group/logout flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50"
              >
                <LogOut size={16} className="text-rose-500 transition-transform group-hover/logout:-translate-x-0.5" />
                Logout
              </button>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
