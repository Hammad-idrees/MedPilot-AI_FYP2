import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Users, RefreshCw, UserCheck, AlertCircle, Search } from "lucide-react";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { PatientCard } from "../../../features/patients/components/PatientCard";
import { PatientDetailsPanel } from "../../../features/patients/components/PatientDetailsPanel";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

/* ── Skeleton card ── */
function SkeletonCard() {
  return (
    <div className="animate-pulse rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-2xl bg-slate-100" />
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-2/3 rounded-full bg-slate-100" />
          <div className="h-2.5 w-1/3 rounded-full bg-slate-100" />
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <div className="h-6 w-16 rounded-lg bg-slate-100" />
        <div className="h-6 w-20 rounded-lg bg-slate-100" />
        <div className="h-6 w-24 rounded-lg bg-slate-100" />
      </div>
    </div>
  );
}

export function DoctorAssignedPatientsPage() {
  const { user, logout } = useAuth();
  const { patients, isLoading, error, refresh } = useMyAssignedPatients();
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState("");

  const selectedPatient = useMemo(() => {
    if (!selectedId) return null;
    return patients.find((p) => p.id === selectedId) || null;
  }, [patients, selectedId]);

  const filtered = useMemo(() => {
    if (!search.trim()) return patients;
    const q = search.toLowerCase();
    return patients.filter(
      (p) =>
        p.fullName?.toLowerCase().includes(q) ||
        p.cnic?.includes(q) ||
        p.phoneNumber?.includes(q),
    );
  }, [patients, search]);

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-7xl px-4 py-7 md:px-8">

        {/* ── Page header ── */}
        <motion.div
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="mb-7 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 px-7 py-6 shadow-lg shadow-blue-500/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
                <Users size={22} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
                  Clinical View
                </p>
                <h1 className="text-xl font-extrabold leading-tight text-white">
                  Assigned Patients
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Count badge */}
              {!isLoading && (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-sm font-bold text-white ring-1 ring-white/20">
                  <UserCheck size={15} />
                  {patients.length} assigned
                </span>
              )}

              {/* Refresh button */}
              <button
                type="button"
                onClick={refresh}
                disabled={isLoading}
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/20 transition-all hover:bg-white/20 disabled:opacity-60"
              >
                <RefreshCw
                  size={15}
                  className={isLoading ? "animate-spin" : ""}
                />
                {isLoading ? "Refreshing…" : "Refresh"}
              </button>
            </div>
          </div>

          {/* Subtitle */}
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-blue-100/80">
            Select any patient card to view their full clinical record in the panel on the right.
          </p>
        </motion.div>

        {/* ── Error banner ── */}
        {error && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            className="mb-5 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <AlertCircle size={18} className="shrink-0 text-red-500" />
            <span className="font-medium">{error.message || "Could not load patients."}</span>
          </motion.div>
        )}

        {/* ── Main two-column layout ── */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_380px] xl:grid-cols-[1fr_420px]">

          {/* Left — patient list */}
          <div>
            {/* Search bar */}
            {!isLoading && patients.length > 0 && (
              <div className="relative mb-4">
                <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, CNIC, or phone…"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-700 shadow-sm placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
            )}

            {/* Cards */}
            <div className="space-y-3">
              {isLoading
                ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
                : filtered.length === 0
                ? (
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center shadow-sm">
                    <Users size={32} className="text-slate-300" />
                    <p className="text-sm font-semibold text-slate-500">
                      {search ? "No patients match your search." : "No patients assigned yet."}
                    </p>
                  </div>
                )
                : filtered.map((p, i) => (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.04, duration: 0.3 }}
                  >
                    <PatientCard
                      patient={p}
                      isSelected={selectedId === p.id}
                      onClick={() =>
                        setSelectedId((cur) => (cur === p.id ? null : p.id))
                      }
                    />
                  </motion.div>
                ))}
            </div>

            {/* Results count */}
            {!isLoading && patients.length > 0 && (
              <p className="mt-4 text-center text-xs text-slate-500">
                {filtered.length} of {patients.length} patient{patients.length !== 1 ? "s" : ""}
              </p>
            )}
          </div>

          {/* Right — details panel (sticky) */}
          <div className="lg:sticky lg:top-24">
            <PatientDetailsPanel patient={selectedPatient} />
          </div>
        </div>
      </main>
    </div>
  );
}
