import { useState } from "react";
import { Button } from "../components/ui/Button";
import { useAuth } from "../features/auth/context/AuthContext";
import { NavLink } from "react-router-dom";
import { Menu, X, LayoutDashboard, UserPlus, UserCog, UserMinus, Users, ChevronRight, ScrollText, Database, GraduationCap, SlidersHorizontal, BarChart3, HeartPulse, Activity } from "lucide-react";
import logoSrc from "../assets/MedpilotAi_admin_logo.png";

/* ── Shared nav-link factory ── */
function SideNavLink({ to, icon: Icon, children, onClick }) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
          isActive
            ? "bg-white/15 text-white shadow-sm ring-1 ring-white/10"
            : "text-white/80 hover:bg-white/10 hover:text-white"
        }`
      }
    >
      {({ isActive }) => (
        <>
          {Icon && (
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                isActive ? "bg-white/20" : "bg-white/8"
              }`}
            >
              <Icon size={15} />
            </span>
          )}
          <span className="flex-1">{children}</span>
          {isActive && <ChevronRight size={14} className="opacity-50" />}
        </>
      )}
    </NavLink>
  );
}

/* ── Sidebar content (shared between desktop & mobile) ── */
function SidebarContent({ user, logout, onNavigate }) {
  return (
    <div className="flex h-full flex-col">
      {/* Logo */}
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
        <img
          src={logoSrc}
          alt="MedPilot AI logo"
          className="h-[38px] w-auto rounded-xl object-contain bg-white"
          style={{ boxShadow: "0 1px 4px rgba(0,0,0,0.06)" }}
        />
        <div>
          <div className="text-base font-bold text-white">MedPilot AI</div>
          <div className="mt-0.5 text-[11px] text-white/70">Clinical Decision Support</div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {user?.role === "SYSTEM_ADMIN" && (
          <>
            <SideNavLink to="/dashboard/admin" icon={LayoutDashboard} onClick={onNavigate}>
              Admin Dashboard
            </SideNavLink>

            <div className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-white/70">
              User Management
            </div>
            <SideNavLink to="/admin/users/create" icon={UserPlus} onClick={onNavigate}>
              Create user
            </SideNavLink>
            <SideNavLink to="/admin/users/edit" icon={UserCog} onClick={onNavigate}>
              Edit user details
            </SideNavLink>
            <SideNavLink to="/admin/users/delete" icon={UserMinus} onClick={onNavigate}>
              Delete user
            </SideNavLink>

            <div className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-white/70">
              Predictive analytics
            </div>
            <SideNavLink to="/admin/predictive-overview" icon={BarChart3} onClick={onNavigate}>
              Clinic overview
            </SideNavLink>
            <SideNavLink to="/admin/predictive-settings" icon={SlidersHorizontal} onClick={onNavigate}>
              Predictive settings
            </SideNavLink>

            <div className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-white/70">
              Security
            </div>
            <SideNavLink to="/admin/audit-log" icon={ScrollText} onClick={onNavigate}>
              Audit log
            </SideNavLink>
          </>
        )}

        {user?.role === "LAB_ADMIN" && (
          <SideNavLink to="/admin/audit-log" icon={ScrollText} onClick={onNavigate}>
            Audit log
          </SideNavLink>
        )}

        {user?.role === "RESEARCHER" && (
          <SideNavLink to="/research/dataset" icon={Database} onClick={onNavigate}>
            De-identified dataset
          </SideNavLink>
        )}

        {user?.role === "STUDENT" && (
          <SideNavLink to="/demo/patients" icon={GraduationCap} onClick={onNavigate}>
            Demo patients
          </SideNavLink>
        )}

        {user?.role === "NURSE" && (
          <>
            <SideNavLink to="/dashboard/nurse" icon={HeartPulse} onClick={onNavigate}>
              Nurse workstation
            </SideNavLink>
            <SideNavLink to="/neural-risk" icon={Activity} onClick={onNavigate}>
              Neural risk screen
            </SideNavLink>
          </>
        )}

        {user?.role === "RECEPTIONIST" && (
          <>
            <SideNavLink to="/dashboard/receptionist" icon={LayoutDashboard} onClick={onNavigate}>
              Receptionist Dashboard
            </SideNavLink>
            <div className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-white/70">
              Patients
            </div>
            <SideNavLink to="/receptionist/patients/create" icon={UserPlus} onClick={onNavigate}>
              Add patient
            </SideNavLink>
            <SideNavLink to="/receptionist/patients/assign" icon={Users} onClick={onNavigate}>
              Assign to doctor
            </SideNavLink>
            <SideNavLink to="/receptionist/patients/delete" icon={UserMinus} onClick={onNavigate}>
              Delete patient
            </SideNavLink>
          </>
        )}

        {user?.role === "DOCTOR" && (
          <>
            <SideNavLink to="/dashboard/doctor" icon={LayoutDashboard} onClick={onNavigate}>
              Doctor Dashboard
            </SideNavLink>
            <div className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-white/70">
              Patients
            </div>
            <SideNavLink to="/doctor/patients/assigned" icon={Users} onClick={onNavigate}>
              Assigned patients
            </SideNavLink>
          </>
        )}
      </nav>

      {/* User footer */}
      <div className="border-t border-white/10 px-5 py-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-sm font-bold text-white">
            {user?.fullName?.[0] ?? "?"}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">
              {user?.fullName}
            </div>
            <div className="text-[11px] text-white/70">
              {user?.role?.replaceAll("_", " ")}
            </div>
          </div>
        </div>
        <Button
          className="w-full border border-white/20 bg-white/10 text-white hover:bg-white/20"
          variant="secondary"
          onClick={logout}
        >
          Logout
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }) {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-(--bg)">
      <div className="flex min-h-screen">

        {/* ── Desktop sidebar ── */}
        <aside className="hidden w-64 shrink-0 flex-col bg-(--sidebar) md:flex">
          <SidebarContent user={user} logout={logout} />
        </aside>

        {/* ── Mobile: top bar + drawer ── */}
        <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-between bg-(--sidebar) px-4 py-3 md:hidden">
          <div className="flex items-center gap-2.5">
            <img
              src={logoSrc}
              alt="MedPilot AI logo"
              className="h-8 w-auto rounded-lg object-contain bg-white"
            />
            <span className="text-sm font-bold text-white">MedPilot AI</span>
          </div>
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
            aria-label="Open menu"
          >
            <Menu size={22} />
          </button>
        </div>

        {/* Mobile drawer overlay */}
        {mobileOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm md:hidden"
            onClick={() => setMobileOpen(false)}
          />
        )}

        {/* Mobile drawer panel */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-72 transform bg-(--sidebar) transition-transform duration-300 ease-in-out md:hidden ${
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {/* Close button */}
          <button
            onClick={() => setMobileOpen(false)}
            className="absolute right-3 top-3 rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
          <SidebarContent
            user={user}
            logout={logout}
            onNavigate={() => setMobileOpen(false)}
          />
        </aside>

        {/* ── Main content ── */}
        <main className="flex-1 overflow-x-hidden pt-14 md:pt-0">
          <div className="mx-auto w-full max-w-5xl px-4 py-5 md:p-8">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
