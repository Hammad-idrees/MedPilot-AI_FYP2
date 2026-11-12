import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  ClipboardList,
  Search,
  UserCheck,
  UserX,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";

const PAGE_SIZE = 8;

const FILTER_OPTIONS = [
  { id: "all",        label: "All" },
  { id: "assigned",   label: "Assigned" },
  { id: "unassigned", label: "Unassigned" },
];

function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function calcAge(dob) {
  if (!dob) return null;
  const diff = Date.now() - new Date(dob).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
}

/* ── Avatar initials circle ── */
function Avatar({ name, colorClass = "bg-indigo-100 text-indigo-600" }) {
  return (
    <div
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${colorClass}`}
    >
      {name?.charAt(0)?.toUpperCase() ?? "?"}
    </div>
  );
}

/* ── Status pill ── */
function StatusPill({ assigned }) {
  return assigned ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      Assigned
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
      Unassigned
    </span>
  );
}

/* ── Skeleton row ── */
function SkeletonRow() {
  return (
    <tr className="animate-pulse border-b border-slate-100">
      {[80, 55, 120, 110, 80, 70, 60].map((w, i) => (
        <td key={i} className="px-5 py-4">
          <div className="h-3 rounded-full bg-slate-100" style={{ width: w }} />
        </td>
      ))}
    </tr>
  );
}

/* ── Sortable column header ── */
function SortTh({ col, sortBy, onSort, children }) {
  return (
    <th className="px-5 py-3 text-left">
      <button
        type="button"
        onClick={() => onSort(col)}
        className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 transition-colors hover:text-indigo-600"
      >
        {children}
        <ArrowUpDown size={11} className={sortBy === col ? "text-indigo-700" : "text-slate-300"} />
      </button>
    </th>
  );
}

/* ── Summary stat chip ── */
function StatChip({ icon: Icon, value, label, colorClass }) {
  return (
    <div className={`flex items-center gap-2 rounded-xl px-3 py-2 ${colorClass}`}>
      <Icon size={14} />
      <span className="text-[12px] font-bold tabular-nums">{value}</span>
      <span className="text-[11px] font-medium">{label}</span>
    </div>
  );
}

export function PatientAssignmentRegistry({ patients = [], isLoading = false }) {
  const navigate = useNavigate();
  const [search, setSearch]   = useState("");
  const [filter, setFilter]   = useState("all");
  const [sortBy, setSortBy]   = useState("createdAt");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage]       = useState(1);

  const handleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortBy(col); setSortDir("asc"); }
    setPage(1);
  };

  const filtered = useMemo(() => {
    let list = [...patients];
    if (filter === "assigned")   list = list.filter((p) => p.assignedDoctorId);
    if (filter === "unassigned") list = list.filter((p) => !p.assignedDoctorId);

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.fullName?.toLowerCase().includes(q) ||
          p.cnic?.toLowerCase().includes(q) ||
          p.assignedDoctor?.fullName?.toLowerCase().includes(q) ||
          p.createdByReceptionist?.fullName?.toLowerCase().includes(q),
      );
    }

    list.sort((a, b) => {
      let av, bv;
      if (sortBy === "patient")     { av = a.fullName ?? ""; bv = b.fullName ?? ""; }
      else if (sortBy === "doctor") { av = a.assignedDoctor?.fullName ?? ""; bv = b.assignedDoctor?.fullName ?? ""; }
      else                          { av = new Date(a.createdAt); bv = new Date(b.createdAt); }
      if (av < bv) return sortDir === "asc" ? -1 : 1;
      if (av > bv) return sortDir === "asc" ? 1 : -1;
      return 0;
    });

    return list;
  }, [patients, filter, search, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageData   = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const assigned   = patients.filter((p) => p.assignedDoctorId).length;
  const unassigned = patients.length - assigned;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">

      {/* ── Header ── */}
      <div className="border-b border-slate-100 bg-gradient-to-r from-indigo-50 via-white to-white px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* Title block */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-200">
              <ClipboardList size={19} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-700">Registry</p>
              <h2 className="text-base font-extrabold text-slate-900 leading-tight">Patient Assignment Registry</h2>
            </div>
          </div>

          {/* Summary chips */}
          <div className="flex flex-wrap items-center gap-2">
            <StatChip
              icon={Users}
              value={patients.length}
              label="total"
              colorClass="bg-slate-100 text-slate-600"
            />
            <StatChip
              icon={UserCheck}
              value={assigned}
              label="assigned"
              colorClass="bg-emerald-50 text-emerald-700"
            />
            <StatChip
              icon={UserX}
              value={unassigned}
              label="unassigned"
              colorClass="bg-amber-50 text-amber-700"
            />
          </div>
        </div>
      </div>

      {/* ── Filters + search bar ── */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-6 py-3">
        {/* Segmented control */}
        <div className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => { setFilter(opt.id); setPage(1); }}
              className={[
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all",
                filter === opt.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-700",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative min-w-[200px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search patient, doctor, receptionist…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          {search && (
            <button
              onClick={() => { setSearch(""); setPage(1); }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600"
              aria-label="Clear"
            >
              ×
            </button>
          )}
        </div>

        <span className="ml-auto whitespace-nowrap text-[11px] text-slate-500">
          {filtered.length} result{filtered.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* ── Table ── */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/50">
              <SortTh col="patient" sortBy={sortBy} onSort={handleSort}>Patient</SortTh>
              <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">Age / Sex</th>
              <SortTh col="doctor" sortBy={sortBy} onSort={handleSort}>
                <Stethoscope size={11} className="inline" />
                Assigned Doctor
              </SortTh>
              <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <UserRound size={11} />
                  Registered By
                </span>
              </th>
              <SortTh col="createdAt" sortBy={sortBy} onSort={handleSort}>Registered</SortTh>
              <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">Status</th>
              <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">Action</th>
            </tr>
          </thead>

          <tbody>
            {isLoading
              ? Array.from({ length: PAGE_SIZE }).map((_, i) => <SkeletonRow key={i} />)
              : pageData.length === 0
              ? (
                <tr>
                  <td colSpan={7}>
                    <div className="flex flex-col items-center justify-center gap-3 py-16">
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                        <ClipboardList size={26} />
                      </div>
                      <p className="text-sm font-semibold text-slate-500">
                        {search || filter !== "all"
                          ? "No patients match your search / filter."
                          : "No patients registered yet."}
                      </p>
                    </div>
                  </td>
                </tr>
              )
              : pageData.map((patient) => {
                  const age = calcAge(patient.dateOfBirth);
                  const genderLabel = patient.gender === "MALE" ? "M" : patient.gender === "FEMALE" ? "F" : "—";

                  return (
                    <tr
                      key={patient.id}
                      className="group border-b border-slate-100 transition-colors hover:bg-indigo-50/40"
                    >
                      {/* Patient */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={patient.fullName} colorClass="bg-indigo-100 text-indigo-600" />
                          <div>
                            <p className="text-[13px] font-semibold text-slate-800 leading-tight">
                              {patient.fullName}
                            </p>
                            <p className="mt-0.5 text-[10px] font-mono text-slate-500">{patient.cnic ?? "—"}</p>
                          </div>
                        </div>
                      </td>

                      {/* Age / Sex */}
                      <td className="px-5 py-3.5">
                        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                          {age != null ? `${age} yr` : "—"}
                          <span className="text-slate-500">·</span>
                          {genderLabel}
                        </div>
                      </td>

                      {/* Assigned Doctor */}
                      <td className="px-5 py-3.5">
                        {patient.assignedDoctor ? (
                          <div className="flex items-center gap-2">
                            <Avatar name={patient.assignedDoctor.fullName} colorClass="bg-teal-100 text-teal-700" />
                            <span className="text-[12px] font-medium text-slate-700">
                              Dr. {patient.assignedDoctor.fullName}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] italic text-slate-500 ring-1 ring-slate-200">
                            Not assigned
                          </span>
                        )}
                      </td>

                      {/* Registered By */}
                      <td className="px-5 py-3.5">
                        {patient.createdByReceptionist ? (
                          <div className="flex items-center gap-2">
                            <Avatar name={patient.createdByReceptionist.fullName} colorClass="bg-violet-100 text-violet-700" />
                            <span className="text-[12px] text-slate-600">
                              {patient.createdByReceptionist.fullName}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[12px] text-slate-500">—</span>
                        )}
                      </td>

                      {/* Registered Date */}
                      <td className="px-5 py-3.5">
                        <span className="text-[12px] text-slate-500">{formatDate(patient.createdAt)}</span>
                      </td>

                      {/* Status */}
                      <td className="px-5 py-3.5">
                        <StatusPill assigned={!!patient.assignedDoctorId} />
                      </td>

                      {/* Action */}
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => navigate("/receptionist/patients/assign")}
                          className={[
                            "rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all",
                            patient.assignedDoctorId
                              ? "border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                              : "bg-indigo-600 text-white shadow-sm shadow-indigo-200 hover:bg-indigo-700",
                          ].join(" ")}
                        >
                          {patient.assignedDoctorId ? "Reassign" : "Assign"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>

      {/* ── Pagination ── */}
      {!isLoading && filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3">
          <span className="text-[11px] text-slate-500">
            Page {page} of {totalPages}&nbsp;·&nbsp;
            <span className="font-semibold text-slate-700">{filtered.length}</span> records
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
              aria-label="Previous page"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={13} />
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
              .reduce((acc, p, idx, arr) => {
                if (idx > 0 && p - arr[idx - 1] > 1) acc.push("…");
                acc.push(p);
                return acc;
              }, [])
              .map((item, i) =>
                item === "…" ? (
                  <span key={`dot-${i}`} className="px-1 text-[11px] text-slate-500">…</span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    className={[
                      "flex h-7 w-7 items-center justify-center rounded-lg border text-[12px] font-semibold transition-all",
                      page === item
                        ? "border-indigo-500 bg-indigo-600 text-white shadow-sm"
                        : "border-slate-200 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600",
                    ].join(" ")}
                  >
                    {item}
                  </button>
                ),
              )}

            <button
              type="button"
              disabled={page === totalPages}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Next page"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      )}

      {/* ── Footer label ── */}
      {!isLoading && filtered.length <= PAGE_SIZE && filtered.length > 0 && (
        <div className="border-t border-slate-100 px-6 py-2.5 text-[11px] text-slate-500">
          Showing all {filtered.length} record{filtered.length !== 1 ? "s" : ""}
        </div>
      )}
    </div>
  );
}
