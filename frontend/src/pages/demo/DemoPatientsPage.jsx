import { useEffect, useRef, useState } from "react";
import { AppShell } from "../../layouts/AppShell";
import { Alert } from "../../components/ui/Alert";
import { useAuth } from "../../features/auth/context/AuthContext";
import { getDemoOverview, listDemoPatients } from "../../features/demo/services/demoService";

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const VITAL_LABELS = [
  ["systolicBp", "Systolic BP"],
  ["diastolicBp", "Diastolic BP"],
  ["heartRate", "Heart rate"],
  ["glucoseMgDl", "Glucose"],
  ["weightKg", "Weight (kg)"],
];

function Overview({ overview }) {
  const { vitals, labReports, visits } = overview;
  return (
    <div className="space-y-4">
      <section>
        <h3 className="text-sm font-bold text-slate-800">Vitals</h3>
        {vitals.length ? (
          <ul className="mt-1 space-y-1 text-sm text-slate-600">
            {vitals.slice(0, 5).map((v) => (
              <li key={v.id}>
                <span className="text-slate-500">{fmtDate(v.recordedAt)}:</span>{" "}
                {VITAL_LABELS.filter(([k]) => v[k] != null).map(([k, label]) => `${label} ${v[k]}`).join(", ")}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-slate-500">None recorded.</p>
        )}
      </section>
      <section>
        <h3 className="text-sm font-bold text-slate-800">Lab results</h3>
        {labReports.length ? (
          labReports.slice(0, 3).map((report) => (
            <div key={report.id} className="mt-1 text-sm text-slate-600">
              <span className="text-slate-500">{fmtDate(report.reportDate)}:</span>{" "}
              {report.results.map((r) => `${r.testName} ${r.value} ${r.unit} (${r.flag.replace("_", " ").toLowerCase()})`).join("; ")}
            </div>
          ))
        ) : (
          <p className="mt-1 text-sm text-slate-500">None recorded.</p>
        )}
      </section>
      <section>
        <h3 className="text-sm font-bold text-slate-800">Visits</h3>
        {visits.length ? (
          <ul className="mt-1 space-y-1 text-sm text-slate-600">
            {visits.slice(0, 5).map((v) => (
              <li key={v.id}>
                <span className="text-slate-500">{fmtDate(v.visitDate)}:</span> {v.summary}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-slate-500">None recorded.</p>
        )}
      </section>
    </div>
  );
}

export function DemoPatientsPage() {
  const { token } = useAuth();
  const [patients, setPatients] = useState(null);
  const [selected, setSelected] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!token) return;
    listDemoPatients(token)
      .then((res) => setPatients(res.patients))
      .catch(setError);
  }, [token]);

  const latestRequest = useRef(0);

  const open = async (patient) => {
    const requestId = (latestRequest.current += 1);
    setSelected(patient);
    setOverview(null);
    setError(null);
    try {
      const res = await getDemoOverview(token, patient.id);
      if (requestId === latestRequest.current) setOverview(res); // ignore a slower answer for a patient no longer selected
    } catch (e) {
      if (requestId === latestRequest.current) setError(e);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">Learning</div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">Demo patients</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Fictional records for practice. Read-only: no real patient data is shown here.
          </p>
        </div>

        {error ? <Alert tone="error" title="Something went wrong">{error.message || "Request failed"}</Alert> : null}

        <div className="grid gap-5 md:grid-cols-[260px_1fr]">
          <div className="space-y-2">
            {patients === null ? <p className="text-sm text-slate-500">Loading...</p> : null}
            {patients?.length === 0 ? <p className="text-sm text-slate-500">No demo patients have been set up yet.</p> : null}
            {patients?.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => open(p)}
                className={`w-full rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                  selected?.id === p.id ? "border-blue-400 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <div className="font-semibold text-slate-800">{p.fullName}</div>
                <div className="text-xs text-slate-500">{p.age} y, {p.gender.toLowerCase()}</div>
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            {!selected ? <p className="text-sm text-slate-500">Choose a patient to see their record.</p> : null}
            {selected && !overview && !error ? <p className="text-sm text-slate-500">Loading...</p> : null}
            {selected && overview ? (
              <>
                <h2 className="mb-3 text-base font-bold text-slate-900">{selected.fullName}</h2>
                <Overview overview={overview} />
              </>
            ) : null}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
