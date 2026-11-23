import { useMemo, useState } from "react";
import { CategoryBadge, Panel } from "./riskUi";
import { RiskProfileEditor } from "./RiskProfileEditor";
import { INPUT_FIELDS, SOURCE_LABEL, bmiPreview, formatDate } from "./riskFormat";

const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function PatientList({ cohort, patientId, onPatientChange, disabled }) {
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? cohort.patients.filter((p) => p.fullName.toLowerCase().includes(q) || String(p.id) === q) : cohort.patients;
  }, [cohort.patients, search]);

  return (
    <Panel title="Your patients, highest risk first">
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
        <ul className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
          {shown.map((p) => {
            const selected = String(p.id) === String(patientId);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onPatientChange(String(p.id))}
                  aria-pressed={selected}
                  disabled={disabled}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected ? "border-blue-400 bg-blue-50 ring-1 ring-blue-300" : "border-slate-200 bg-slate-50 hover:border-blue-200"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-slate-800">{p.fullName}</span>
                    <span className="text-xs text-slate-500">
                      {p.age} yrs · #{p.id}
                      {p.latest ? ` · assessed ${formatDate(p.latest.createdAt)}` : " · not assessed"}
                    </span>
                  </span>
                  {p.latest ? <CategoryBadge category={p.latest.topCategory} /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function FieldInput({ field, record, provenance, edited, onEdit }) {
  const recordValue = record?.[field.key];
  const value = edited[field.key] ?? recordValue ?? "";
  const source = edited[field.key] != null ? SOURCE_LABEL.clinician : provenance?.[field.key] ? SOURCE_LABEL[provenance[field.key].source] : null;
  const date = edited[field.key] == null ? formatDate(provenance?.[field.key]?.date) : "";
  const id = `risk-${field.key}`;

  const change = (raw) => onEdit(field.key, raw === "" ? null : Number(raw));

  return (
    <div>
      <label htmlFor={id} className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
        {field.label} {field.unit ? <span className="font-medium normal-case text-slate-500">({field.unit})</span> : null}
      </label>
      {field.options ? (
        <select id={id} className={`${fieldCls} mt-1`} value={value} onChange={(e) => change(e.target.value)}>
          <option value="">Not recorded</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input id={id} type="number" step={field.step} className={`${fieldCls} mt-1`} value={value} onChange={(e) => change(e.target.value)} />
      )}
      <p className="mt-0.5 h-4 text-[10px] text-slate-500">{source ? `${source}${date ? ` · ${date}` : ""}` : value === "" ? "Not in record" : ""}</p>
    </div>
  );
}

function InputsForm({ inputs, edited, onEdit }) {
  if (inputs.isLoading && !inputs.data) return <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  if (inputs.error) return <p className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">{inputs.error}</p>;
  if (!inputs.data) return null;

  const { features, provenance, weightKg } = inputs.data;
  const height = edited.heightCm ?? inputs.data.heightCm;
  const bmi = features.bmi != null && edited.heightCm == null ? features.bmi : bmiPreview(weightKg, height);

  return (
    <Panel title={`Inputs for ${inputs.data.patient.fullName}`}>
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <span className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Age {features.age}</span>
        <span className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Sex {features.sex ? features.sex.toLowerCase() : "not recorded"}</span>
        <span className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Weight {weightKg ? `${weightKg} kg` : "not recorded"}</span>
        <span className="rounded-lg bg-blue-50 px-3 py-1.5 font-semibold text-blue-800">BMI {bmi ?? "needs height"}</span>
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {INPUT_FIELDS.map((field) => (
          <FieldInput key={field.key} field={field} record={{ ...features, heightCm: inputs.data.heightCm }} provenance={provenance} edited={edited} onEdit={onEdit} />
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-500">
        Values come from the latest vitals and lab results. Anything you type replaces the record for this assessment only. Inputs left
        empty are estimated from typical values and listed with the result.
      </p>
    </Panel>
  );
}

export function Step1_PatientInput({ cohort, patientId, onPatientChange, inputs, edited, onEdit, onRun, isRunning, runError, profile }) {
  return (
    <div className="space-y-5">
      <PatientList cohort={cohort} patientId={patientId} onPatientChange={onPatientChange} disabled={isRunning} />
      {patientId ? <InputsForm inputs={inputs} edited={edited} onEdit={onEdit} /> : null}
      {patientId ? <RiskProfileEditor profile={profile} /> : null}

      {runError ? <p className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-semibold text-red-700">{runError}</p> : null}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onRun}
          disabled={!patientId || !inputs.data || isRunning}
          className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-200 transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
        >
          {isRunning ? "Running assessment…" : "Run risk assessment"}
        </button>
      </div>
    </div>
  );
}
