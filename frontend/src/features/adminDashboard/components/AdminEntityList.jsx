import { useMemo, useState } from "react";
import { useAdminEntityList } from "../hooks/useAdminEntityList";

/* ── helpers ─────────────────────────────────────────── */
function age(dob) {
  if (!dob) return "—";
  const diff = Date.now() - new Date(dob).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
}

function fmt(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/* ── tab config ──────────────────────────────────────── */
const TABS = [
  { id: "all",           label: "All users",     color: "blue"   },
  { id: "DOCTOR",        label: "Doctors",       color: "indigo" },
  { id: "RECEPTIONIST",  label: "Receptionists", color: "cyan"   },
  { id: "NURSE",         label: "Nurses",        color: "pink"   },
  { id: "PATIENT",       label: "Patients",      color: "emerald"},
];

const TAB_COLORS = {
  blue:    { active: "bg-blue-600 text-white",    idle: "text-blue-700 hover:bg-blue-50"    },
  indigo:  { active: "bg-indigo-600 text-white",  idle: "text-indigo-700 hover:bg-indigo-50"},
  cyan:    { active: "bg-cyan-600 text-white",    idle: "text-cyan-700 hover:bg-cyan-50"    },
  emerald: { active: "bg-emerald-600 text-white", idle: "text-emerald-700 hover:bg-emerald-50"},
  pink:    { active: "bg-pink-600 text-white",    idle: "text-pink-700 hover:bg-pink-50"    },
};

/* ── role badge ──────────────────────────────────────── */
function RoleBadge({ role }) {
  const map = {
    DOCTOR:       "bg-indigo-50 text-indigo-700 ring-indigo-200",
    RECEPTIONIST: "bg-cyan-50 text-cyan-700 ring-cyan-200",
    NURSE:        "bg-pink-50 text-pink-700 ring-pink-200",
    SYSTEM_ADMIN: "bg-rose-50 text-rose-700 ring-rose-200",
    PATIENT:      "bg-emerald-50 text-emerald-700 ring-emerald-200",
  };
  const cls = map[role] ?? "bg-slate-50 text-slate-600 ring-slate-200";
  const labels = {
    DOCTOR: "Doctor", RECEPTIONIST: "Receptionist", NURSE: "Nurse",
    SYSTEM_ADMIN: "Admin", PATIENT: "Patient",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${cls}`}>
      {labels[role] ?? role}
    </span>
  );
}

/* ── skeleton row ────────────────────────────────────── */
function SkeletonRows({ cols = 5 }) {
  return Array.from({ length: 5 }).map((_, i) => (
    <tr key={i} className="border-t border-slate-100">
      {Array.from({ length: cols }).map((__, j) => (
        <td key={j} className="px-4 py-3">
          <div className="h-3 animate-pulse rounded-full bg-slate-100" style={{ width: `${50 + ((i + j) * 17) % 40}%` }} />
        </td>
      ))}
    </tr>
  ));
}

/* ── empty state ─────────────────────────────────────── */
function Empty({ message }) {
  return (
    <tr>
      <td colSpan={99} className="py-12 text-center text-sm text-slate-500">
        {message}
      </td>
    </tr>
  );
}

/* ── Users table (Doctors / Receptionists / All) ─────── */
function UsersTable({ rows, loading }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[640px] w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Role</th>
            <th className="px-4 py-3">Email</th>
            <th className="px-4 py-3">Phone</th>
            <th className="px-4 py-3">Hospital</th>
            <th className="px-4 py-3">Specialization</th>
            <th className="px-4 py-3">Joined</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <SkeletonRows cols={7} />
          ) : rows.length === 0 ? (
            <Empty message="No users found." />
          ) : (
            rows.map((u) => (
              <tr key={u.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50/60">
                <td className="px-4 py-3 font-medium text-slate-800">{u.fullName || "—"}</td>
                <td className="px-4 py-3"><RoleBadge role={u.role} /></td>
                <td className="px-4 py-3 text-slate-500 truncate max-w-[180px]">{u.email || "—"}</td>
                <td className="px-4 py-3 text-slate-500">{u.phoneNumber || "—"}</td>
                <td className="px-4 py-3 text-slate-500 truncate max-w-[140px]">{u.hospital || "—"}</td>
                <td className="px-4 py-3 text-slate-500">{u.doctorProfile?.specialization || "—"}</td>
                <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmt(u.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ── Patients table ──────────────────────────────────── */
function PatientsTable({ rows, loading }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[700px] w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Age / Gender</th>
            <th className="px-4 py-3">CNIC</th>
            <th className="px-4 py-3">Blood Group</th>
            <th className="px-4 py-3">Phone</th>
            <th className="px-4 py-3">Assigned Doctor</th>
            <th className="px-4 py-3">Registered</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <SkeletonRows cols={7} />
          ) : rows.length === 0 ? (
            <Empty message="No patients found." />
          ) : (
            rows.map((p) => (
              <tr key={p.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50/60">
                <td className="px-4 py-3 font-medium text-slate-800">{p.fullName || "—"}</td>
                <td className="px-4 py-3 text-slate-500">
                  {age(p.dateOfBirth)} yrs &middot; {p.gender ? p.gender.charAt(0).toUpperCase() + p.gender.slice(1).toLowerCase() : "—"}
                </td>
                <td className="px-4 py-3 text-slate-500 font-mono text-xs">{p.cnic || "—"}</td>
                <td className="px-4 py-3">
                  {p.bloodGroup ? (
                    <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-600 ring-1 ring-red-200">
                      {p.bloodGroup}
                    </span>
                  ) : "—"}
                </td>
                <td className="px-4 py-3 text-slate-500">{p.phoneNumber || "—"}</td>
                <td className="px-4 py-3 text-slate-500">
                  {p.assignedDoctor ? (
                    <span className="font-medium text-indigo-700">{p.assignedDoctor.fullName}</span>
                  ) : (
                    <span className="text-amber-600 text-xs font-medium">Unassigned</span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmt(p.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ── main component ──────────────────────────────────── */
export function AdminEntityList() {
  const { users, patients, loading, error, reload } = useAdminEntityList();
  const [activeTab, setActiveTab] = useState("all");
  const [search, setSearch] = useState("");

  const doctors      = useMemo(() => users.filter((u) => u.role === "DOCTOR"), [users]);
  const receptionists = useMemo(() => users.filter((u) => u.role === "RECEPTIONIST"), [users]);
  const nurses       = useMemo(() => users.filter((u) => u.role === "NURSE"), [users]);

  const counts = {
    all:          users.length,
    DOCTOR:       doctors.length,
    RECEPTIONIST: receptionists.length,
    NURSE:        nurses.length,
    PATIENT:      patients.length,
  };

  const q = search.toLowerCase().trim();

  const filteredUsers = useMemo(() => {
    const base = activeTab === "all" ? users : activeTab === "DOCTOR" ? doctors : activeTab === "NURSE" ? nurses : receptionists;
    if (!q) return base;
    return base.filter(
      (u) =>
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phoneNumber?.includes(q) ||
        u.hospital?.toLowerCase().includes(q) ||
        u.doctorProfile?.specialization?.toLowerCase().includes(q),
    );
  }, [activeTab, users, doctors, receptionists, nurses, q]);

  const filteredPatients = useMemo(() => {
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.fullName?.toLowerCase().includes(q) ||
        p.cnic?.includes(q) ||
        p.phoneNumber?.includes(q) ||
        p.assignedDoctor?.fullName?.toLowerCase().includes(q),
    );
  }, [patients, q]);

  const isPatientTab = activeTab === "PATIENT";
  const displayCount = isPatientTab ? filteredPatients.length : filteredUsers.length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="text-sm font-bold text-slate-800">System registry</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            All users, doctors, receptionists and patients in MedPilot AI.
          </p>
        </div>
        <button
          onClick={reload}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
        >
          <svg className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M4 4v5h.582M20 20v-5h-.581M5.635 19A9 9 0 1 0 4.582 9H4" />
          </svg>
          Refresh
        </button>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((tab) => {
            const colors = TAB_COLORS[tab.color];
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => { setActiveTab(tab.id); setSearch(""); }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${isActive ? colors.active : `bg-transparent ${colors.idle}`}`}
              >
                {tab.label}
                <span className={`rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums ${isActive ? "bg-black/20 text-white" : "bg-slate-100 text-slate-600"}`}>
                  {counts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="relative ml-auto">
          <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
            fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <circle cx="11" cy="11" r="8" strokeWidth={2} />
            <path d="m21 21-4.35-4.35" strokeWidth={2} strokeLinecap="round" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            className="w-44 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 sm:w-56"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600"
              aria-label="Clear search"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="mx-5 mt-3 rounded-lg border border-red-100 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Table area */}
      <div className="min-h-[200px]">
        {isPatientTab ? (
          <PatientsTable rows={filteredPatients} loading={loading} />
        ) : (
          <UsersTable rows={filteredUsers} loading={loading} />
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        Showing {displayCount} {isPatientTab ? "patient" : "user"}{displayCount !== 1 ? "s" : ""}
        {q ? ` matching "${search}"` : ""}
      </div>
    </section>
  );
}
