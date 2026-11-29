import { useMemo, useState } from "react";
import { CategoryBadge, Panel } from "./riskUi";
import { PriorityReason } from "./PriorityReason";
import { formatDate } from "./riskFormat";

const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const MODES = [
  { key: "risk", label: "Highest risk first" },
  { key: "priority", label: "Priority" },
];

// In priority mode patients are ordered by the score from the server; anyone it did not score (under 18) goes last.
function rankByPriority(patients, triage) {
  const scored = new Map((triage?.data?.patients ?? []).map((p) => [p.id, p]));
  return patients
    .map((p) => ({ ...p, priority: scored.get(p.id) ?? null }))
    .sort((a, b) => (b.priority?.score ?? -1) - (a.priority?.score ?? -1) || a.fullName.localeCompare(b.fullName));
}

function ModeToggle({ mode, onModeChange }) {
  return (
    <div role="group" aria-label="Order patients by" className="mb-3 inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
      {MODES.map((m) => (
        <button
          key={m.key}
          type="button"
          onClick={() => onModeChange(m.key)}
          aria-pressed={mode === m.key}
          className={`rounded-md px-3 py-1.5 transition-colors ${mode === m.key ? "bg-white text-blue-700 shadow-sm ring-1 ring-blue-200" : "text-slate-600 hover:text-slate-900"}`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

function PriorityNotes({ triage }) {
  return (
    <>
      <p className="mb-3 text-xs text-slate-500">
        Priority adds the latest risk category, overdue care gaps and worsening trends. It orders a worklist; it is not a diagnosis, and a low score does not mean a
        patient is well. Patients under 18 are not scored.
      </p>
      {triage?.isLoading ? (
        <p role="status" className="mb-3 text-xs text-slate-500">
          Calculating priorities…
        </p>
      ) : null}
      {triage?.error ? (
        <p role="alert" className="mb-3 text-xs font-semibold text-red-700">
          {triage.error} Showing the risk order instead.
        </p>
      ) : null}
      {triage?.data?.truncated ? <p className="mb-3 text-xs font-semibold text-amber-800">Only the first patients were scored: the list is longer than the limit.</p> : null}
    </>
  );
}

function PatientRow({ patient, selected, disabled, showPriority, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(String(patient.id))}
      aria-pressed={selected}
      disabled={disabled}
      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        selected ? "border-blue-400 bg-blue-50 ring-1 ring-blue-300" : "border-slate-200 bg-slate-50 hover:border-blue-200"
      }`}
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-bold text-slate-800">{patient.fullName}</span>
        <span className="text-xs text-slate-500">
          {patient.age} yrs · #{patient.id}
          {patient.latest ? ` · assessed ${formatDate(patient.latest.createdAt)}` : " · not assessed"}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {showPriority ? (
          <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-white">
            {patient.priority ? `Priority ${patient.priority.score}` : "Not scored"}
          </span>
        ) : null}
        {patient.latest ? <CategoryBadge category={patient.latest.topCategory} /> : null}
      </span>
    </button>
  );
}

/**
 * @param {{mode?: "risk"|"priority", onModeChange?: Function, triage?: {data, isLoading, error}}} props
 *   Without `onModeChange` there is no toggle and the list stays in risk order.
 */
export function PatientList({ cohort, patientId, onPatientChange, disabled, mode = "risk", onModeChange, triage }) {
  const [search, setSearch] = useState("");
  const priorityOn = mode === "priority" && onModeChange != null;
  const ranked = priorityOn && Boolean(triage?.data);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matching = q ? cohort.patients.filter((p) => p.fullName.toLowerCase().includes(q) || String(p.id) === q) : cohort.patients;
    return ranked ? rankByPriority(matching, triage) : matching;
  }, [cohort.patients, search, ranked, triage]);

  return (
    <Panel title={priorityOn ? "Your patients, highest priority first" : "Your patients, highest risk first"}>
      {onModeChange ? <ModeToggle mode={mode} onModeChange={onModeChange} /> : null}
      {priorityOn ? <PriorityNotes triage={triage} /> : null}
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by name or ID…"
        className={`${fieldCls} mb-3`}
        aria-label="Search patients"
      />
      {cohort.isLoading ? (
        <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
      ) : cohort.error ? (
        <p className="text-sm font-semibold text-red-600">{cohort.error}</p>
      ) : shown.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-500">No assigned patients found</p>
      ) : (
        <ul className="grid max-h-96 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
          {shown.map((p) => (
            <li key={p.id}>
              <PatientRow patient={p} selected={String(p.id) === String(patientId)} disabled={disabled} showPriority={ranked} onSelect={onPatientChange} />
              {ranked && p.priority ? <PriorityReason priority={p.priority} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
