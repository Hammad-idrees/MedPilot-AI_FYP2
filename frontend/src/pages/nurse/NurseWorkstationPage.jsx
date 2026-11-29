import { useMemo, useState } from "react";
import { AppShell } from "../../layouts/AppShell";
import { useAuth } from "../../features/auth/context/AuthContext";
import { useNursePatients, useNurseRecords } from "../../features/nurse/hooks/useNurse";
import { ageInYears } from "../../features/nurse/utils/age";
import { useRiskProfile } from "../../features/predictive/hooks/usePredictive";
import { VitalsSection } from "../doctor/patientProfile/components/VitalsSection";
import { LabsSection } from "../doctor/patientProfile/components/LabsSection";
import { RiskProfileEditor } from "../doctor/predictiveAnalytics/components/RiskProfileEditor";
import { NurseAssessmentPanel } from "./NurseAssessmentPanel";

const TABS = [
  { id: "vitals", label: "Vitals" },
  { id: "labs", label: "Lab results" },
  { id: "profile", label: "Risk profile" },
  { id: "assessment", label: "Risk assessment" },
];

const sexLabel = (gender) => (gender ? `${gender[0]}${gender.slice(1).toLowerCase()}` : "");

function PatientList({ patients, selectedId, onSelect, isLoading, error, onRetry }) {
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? patients.filter((p) => p.fullName.toLowerCase().includes(q) || p.assignedDoctor?.fullName?.toLowerCase().includes(q)) : patients;
  }, [patients, search]);

  return (
    <aside aria-label="Your patients" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 p-4">
        <h2 className="text-sm font-bold text-slate-800">Your patients ({patients.length})</h2>
        <label htmlFor="nurse-patient-search" className="sr-only">
          Search patients
        </label>
        <input
          id="nurse-patient-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by patient or doctor"
          className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
        />
      </div>

      {error ? (
        <div className="space-y-2 p-4">
          <p role="alert" className="text-sm font-semibold text-red-700">
            {error}
          </p>
          <button type="button" onClick={onRetry} className="text-xs font-bold text-blue-700 underline">
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div className="space-y-2 p-4" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : patients.length === 0 ? (
        <p className="p-4 text-sm text-slate-600">No patients yet. You see the patients of the doctors you are linked to; ask the administrator if this looks wrong.</p>
      ) : shown.length === 0 ? (
        <p className="p-4 text-sm text-slate-600">No patient matches your search.</p>
      ) : (
        <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
          {shown.map((p) => {
            const selected = p.id === selectedId;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onSelect(p.id)}
                  aria-pressed={selected}
                  className={`block w-full px-4 py-3 text-left transition focus:outline-none focus-visible:bg-blue-50 ${selected ? "bg-blue-50" : "hover:bg-slate-50"}`}
                >
                  <span className="block text-sm font-semibold text-slate-900">{p.fullName}</span>
                  <span className="block text-xs text-slate-500">
                    {[ageInYears(p.dateOfBirth) != null ? `${ageInYears(p.dateOfBirth)} y` : null, sexLabel(p.gender), p.assignedDoctor?.fullName].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function PatientWorkspace({ patient }) {
  const [tab, setTab] = useState("vitals");
  const records = useNurseRecords(patient.id);
  const profile = useRiskProfile(patient.id);

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">{patient.fullName}</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          {[ageInYears(patient.dateOfBirth) != null ? `${ageInYears(patient.dateOfBirth)} years` : null, sexLabel(patient.gender), patient.heightCm ? `${patient.heightCm} cm` : null, patient.weight ? `${patient.weight} kg` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {patient.assignedDoctor ? <p className="mt-0.5 text-xs text-slate-500">Doctor: {patient.assignedDoctor.fullName}</p> : null}
      </header>

      <div role="tablist" aria-label="Patient tasks" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`nurse-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="nurse-tabpanel"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              tab === t.id ? "bg-blue-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="nurse-tabpanel" aria-labelledby={`nurse-tab-${tab}`}>
        {records.error && (tab === "vitals" || tab === "labs") ? (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {records.error}
          </p>
        ) : null}
        {tab === "vitals" ? <VitalsSection patientId={patient.id} vitals={records.vitals} onChanged={records.reload} /> : null}
        {tab === "labs" ? <LabsSection patientId={patient.id} labReports={records.labReports} onChanged={records.reload} /> : null}
        {tab === "profile" ? <RiskProfileEditor profile={profile} /> : null}
        {tab === "assessment" ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <NurseAssessmentPanel key={patient.id} patient={patient} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function NurseWorkstationPage() {
  const { user } = useAuth();
  const { patients, isLoading, error, reload } = useNursePatients();
  const [selectedId, setSelectedId] = useState(null);
  const selected = patients.find((p) => p.id === selectedId) ?? null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-white via-blue-50/55 to-sky-50/65 p-6 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">Nurse workstation</div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">{user?.fullName ? `Welcome, ${user.fullName}` : "Welcome"}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Record vitals and lab results, fill in the risk profile and run a risk assessment for the patients of the doctors you work with.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <PatientList patients={patients} selectedId={selectedId} onSelect={setSelectedId} isLoading={isLoading} error={error} onRetry={reload} />
          {selected ? (
            <PatientWorkspace key={selected.id} patient={selected} />
          ) : (
            <div className="flex min-h-48 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Choose a patient to record vitals, enter lab results, fill in the risk profile or run an assessment.
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
