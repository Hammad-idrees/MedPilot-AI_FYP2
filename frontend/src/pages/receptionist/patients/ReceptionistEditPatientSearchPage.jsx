import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { usePatients } from "../../../features/patients/hooks/usePatients";
import { ReceptionistTopNavbar } from "../dashboard/components/ReceptionistTopNavbar";
import { Alert } from "../../../components/ui/Alert";

function calcAge(dob) {
  if (!dob) return "—";
  const diff = Date.now() - new Date(dob).getTime();
  return Math.floor(diff / (365.25 * 24 * 3600 * 1000));
}

export function ReceptionistEditPatientSearchPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { patients, isLoading, error } = usePatients();
  const [query, setQuery] = useState("");

  const filtered = patients.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.fullName?.toLowerCase().includes(q) ||
      p.cnic?.toLowerCase().includes(q) ||
      String(p.id).includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-(--bg)">
      <ReceptionistTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        {/* Header */}
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-[#EFF6FF] via-white to-[#DBEAFE] p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-sm shadow-indigo-200">
              <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Patient Records</p>
              <h1 className="text-lg font-extrabold text-slate-900">Edit Patient</h1>
              <p className="text-xs text-slate-500">Search and select a patient to edit their details</p>
            </div>
          </div>
        </div>

        {error && (
          <Alert tone="error" title="Could not load patients">
            {error.message || "Request failed"}
          </Alert>
        )}

        {/* Search */}
        <div className="relative">
          <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, CNIC, or patient ID…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-800 shadow-sm placeholder-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        {/* Patient list */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {/* Table header */}
          <div className="grid grid-cols-12 gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <span className="col-span-1">ID</span>
            <span className="col-span-4">Name</span>
            <span className="col-span-3">CNIC</span>
            <span className="col-span-2">Age / Gender</span>
            <span className="col-span-2 text-right">Action</span>
          </div>

          {isLoading ? (
            <div className="space-y-0">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 border-b border-slate-50 px-5 py-3.5">
                  {[1, 4, 3, 2, 2].map((cols, j) => (
                    <div key={j} className={`col-span-${cols} h-4 animate-pulse rounded bg-slate-100`} />
                  ))}
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12">
              <svg className="h-10 w-10 text-slate-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <p className="text-sm font-semibold text-slate-500">
                {query ? "No patients match your search" : "No patients registered yet"}
              </p>
            </div>
          ) : (
            filtered.slice(0, 100).map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-12 items-center gap-2 border-b border-slate-50 px-5 py-3.5 last:border-0 hover:bg-blue-50/40 transition-colors"
              >
                <span className="col-span-1 text-xs font-bold text-slate-500">#{p.id}</span>
                <div className="col-span-4 min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{p.fullName}</p>
                  {p.bloodGroup && (
                    <span className="text-[10px] font-medium text-slate-500">{p.bloodGroup}</span>
                  )}
                </div>
                <span className="col-span-3 text-xs text-slate-500 font-mono">{p.cnic}</span>
                <span className="col-span-2 text-xs text-slate-500">
                  {calcAge(p.dateOfBirth)} y · {p.gender?.charAt(0) ?? "—"}
                </span>
                <div className="col-span-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => navigate(`/receptionist/patients/edit?id=${p.id}`)}
                    className="flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                    Edit
                  </button>
                </div>
              </div>
            ))
          )}

          {filtered.length > 100 && (
            <div className="border-t border-slate-100 px-5 py-3 text-center text-xs text-slate-500">
              Showing first 100 results — refine your search to find specific patients
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
