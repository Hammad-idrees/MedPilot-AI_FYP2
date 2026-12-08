import { useMemo, useState } from "react";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { usePatientRecords } from "../../../features/patientRecords/hooks/usePatientRecords";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { ClinicalDataPanel } from "./components/ClinicalDataPanel";
import { LabInterpretationPanel } from "../../../features/decisionSupport/components/LabInterpretationPanel";
import { LabReportCard } from "./components/LabReportCard";
import { useLocation } from "react-router-dom";
import { useVoice } from "../../../features/voice/context/voiceContext";
import {
  User, FileText, Pill, Activity,
  ChevronDown, ChevronUp, Search, AlertTriangle, ScanLine, HeartPulse, FlaskConical,
} from "lucide-react";

// ─── helpers ──────────────────────────────────────────────────────────────────
function calcAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 ? age : null;
}

function fmt(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

function fmtTime(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// ─── sub-components ───────────────────────────────────────────────────────────
function InfoChip({ label, value, accent }) {
  return (
    <div className={`rounded-xl border px-3 py-2 ${accent || "border-slate-100 bg-slate-50"}`}>
      <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</p>
      <p className="mt-0.5 text-sm font-bold text-slate-800 leading-tight">{value || "—"}</p>
    </div>
  );
}

function PatientInfoCard({ patient }) {
  const age = calcAge(patient.dateOfBirth);
  const meds = patient.currentMedications
    ? patient.currentMedications.split(",").map((m) => m.trim()).filter(Boolean)
    : [];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center gap-3 border-b border-slate-100 bg-linear-to-r from-blue-50/60 to-white px-5 py-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xl font-bold text-white shadow-md shadow-blue-200">
          {patient.fullName?.charAt(0)?.toUpperCase()}
        </div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">{patient.fullName}</h2>
          <p className="text-xs text-slate-500">
            {age != null ? `${age} yrs` : "—"} · {patient.gender} · {patient.bloodGroup}
          </p>
        </div>
        <div className="ml-auto text-right">
          <p className="text-[10px] text-slate-500">Registered</p>
          <p className="text-xs font-semibold text-slate-600">{fmt(patient.createdAt)}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3 lg:grid-cols-4">
        <InfoChip label="Date of Birth"  value={fmt(patient.dateOfBirth)} />
        <InfoChip label="CNIC"           value={patient.cnic} />
        <InfoChip label="Phone"          value={patient.phoneNumber} />
        <InfoChip label="Weight"         value={patient.weight ? `${patient.weight} kg` : null} />
        <InfoChip label="Height"         value={patient.heightCm ? `${patient.heightCm} cm` : null} />
        {patient.allergies && (
          <InfoChip label="Allergies"    value={patient.allergies}
            accent="border-red-100 bg-red-50" />
        )}
        {patient.chronicDiseases && (
          <InfoChip label="Chronic Conditions" value={patient.chronicDiseases}
            accent="border-amber-100 bg-amber-50" />
        )}
      </div>

      {meds.length > 0 && (
        <div className="border-t border-slate-100 px-4 pb-4">
          <p className="mb-2 mt-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Current Medications
          </p>
          <div className="flex flex-wrap gap-1.5">
            {meds.map((m) => (
              <span key={m} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                <Pill size={9} /> {m}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const LIKELIHOOD_BADGE = {
  high: { label: "High", cls: "bg-emerald-100 text-emerald-700" },
  moderate: { label: "Medium", cls: "bg-amber-100 text-amber-700" },
  low: { label: "Low", cls: "bg-slate-100 text-slate-500" },
};

// Claude diagnoses carry a confidence level. Older records carry a percentage (0-100), or a fraction (0-1).
function ConfBadge({ value, likelihood }) {
  const band = LIKELIHOOD_BADGE[likelihood];
  if (band) return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${band.cls}`}>{band.label} confidence</span>;
  const n = Number(value) || 0;
  const pct = Math.min(100, Math.round(n > 1 ? n : n * 100));
  const color = pct >= 70 ? "bg-emerald-100 text-emerald-700" : pct >= 40 ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500";
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${color}`}>{pct}%</span>;
}

function DiagnosisReportCard({ report }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50/60 transition-colors"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600 mt-0.5">
            <FileText size={16} />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">{report.chiefComplaint}</p>
            <p className="text-xs text-slate-500">
              {report.symptomsText} · {fmtTime(report.createdAt)}
            </p>
            <p className="text-[11px] text-slate-500">by Dr. {report.doctor?.fullName}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
            {report.differentials?.length || 0} differentials
          </span>
          {open ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-100 px-5 py-4 space-y-3">
          {report.vitals && (
            <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5">
              <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Vitals</p>
              <p className="mt-0.5 text-sm text-slate-700">{report.vitals}</p>
            </div>
          )}

          {report.urgentFlags?.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 px-4 py-2.5">
              <AlertTriangle size={14} className="text-red-500 mt-0.5 shrink-0" />
              <p className="text-xs font-semibold text-red-700">{report.urgentFlags.join(" · ")}</p>
            </div>
          )}

          <div className="space-y-2">
            {(report.differentials || []).map((d, i) => (
              <div key={i} className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{d.diagnosis}</p>
                    {d.reasoning && <p className="text-xs text-slate-500 mt-0.5 max-w-md">{d.reasoning}</p>}
                  </div>
                </div>
                <ConfBadge value={d.confidence} likelihood={d.likelihood} />
              </div>
            ))}
          </div>

          {report.notes && (
            <p className="text-xs italic text-slate-500">Notes: {report.notes}</p>
          )}
        </div>
      )}
    </div>
  );
}

function PrescriptionCard({ record }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50/60 transition-colors"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 mt-0.5">
            <Pill size={16} />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">
              {record.drugs?.length || 0} drug{(record.drugs?.length || 0) !== 1 ? "s" : ""} prescribed
            </p>
            <p className="text-xs text-slate-500">{fmtTime(record.createdAt)}</p>
            <p className="text-[11px] text-slate-500">by Dr. {record.doctor?.fullName}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {(record.drugs || []).slice(0, 3).map((d) => (
              <span key={d.drugName} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                {d.drugName}
              </span>
            ))}
            {(record.drugs?.length || 0) > 3 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                +{record.drugs.length - 3}
              </span>
            )}
          </div>
          {open ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-100 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2 text-left">#</th>
                <th className="px-4 py-2 text-left">Drug</th>
                <th className="px-4 py-2 text-left">Dose</th>
                <th className="px-4 py-2 text-left">Route</th>
                <th className="px-4 py-2 text-left">Frequency</th>
                <th className="px-4 py-2 text-left">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {(record.drugs || []).map((d, i) => (
                <tr key={i} className="hover:bg-slate-50/50">
                  <td className="px-4 py-2.5 text-xs text-slate-500">{i + 1}</td>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{d.drugName}</td>
                  <td className="px-4 py-2.5 font-semibold text-blue-700">{d.dose}</td>
                  <td className="px-4 py-2.5 text-slate-600">{d.route}</td>
                  <td className="px-4 py-2.5 text-slate-600">{d.frequency}</td>
                  <td className="px-4 py-2.5 text-slate-600">{d.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {record.notes && (
            <p className="border-t border-slate-100 px-5 py-2.5 text-xs italic text-slate-500">
              Notes: {record.notes}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function XrayReportCard({ report }) {
  const [open, setOpen] = useState(false);

  const scores = report.pathologyScores && typeof report.pathologyScores === "object"
    ? Object.entries(report.pathologyScores).sort(([, a], [, b]) => Number(b) - Number(a))
    : [];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50/60 transition-colors"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 mt-0.5">
            <ScanLine size={16} />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">
              {report.imageName || "Chest X-ray"}
            </p>
            <p className="text-xs text-slate-500">{fmtTime(report.createdAt)}</p>
            <p className="text-[11px] text-slate-500">by Dr. {report.doctor?.fullName}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {scores.length > 0 && (
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              {scores.length} condition{scores.length !== 1 ? "s" : ""} scored
            </span>
          )}
          {open ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-100 px-5 py-4 space-y-4">
          {/* Findings */}
          <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
            <p className="mb-1 text-[9px] font-bold uppercase tracking-widest text-slate-500">AI Findings</p>
            <p className="whitespace-pre-wrap text-sm text-slate-700 leading-relaxed">{report.findings}</p>
          </div>

          {/* Pathology scores */}
          {scores.length > 0 && (
            <div>
              <p className="mb-2 text-[9px] font-bold uppercase tracking-widest text-slate-500">Pathology Scores</p>
              <div className="space-y-2">
                {scores.map(([label, pct]) => {
                  const value = Math.min(100, Math.max(0, Number(pct) || 0));
                  const color = value >= 60 ? "bg-red-500" : value >= 30 ? "bg-amber-400" : "bg-emerald-500";
                  const textColor = value >= 60 ? "text-red-600" : value >= 30 ? "text-amber-600" : "text-emerald-600";
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">{label}</span>
                        <span className={`text-xs font-bold tabular-nums ${textColor}`}>{value.toFixed(1)}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${color}`} style={{ width: `${value}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyHistory({ label }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 py-12 text-center">
      <Activity size={28} className="mb-3 text-slate-300" />
      <p className="text-sm font-semibold text-slate-500">No {label} saved yet</p>
      <p className="mt-0.5 text-xs text-slate-500">Records will appear here once saved from the relevant module.</p>
    </div>
  );
}

// ─── main page ────────────────────────────────────────────────────────────────
export function DoctorPatientProfilePage() {
  const { user, logout } = useAuth();
  const { patients, isLoading: loadingPatients } = useMyAssignedPatients();
  // the voice assistant opens a patient by navigating here with the id
  const location = useLocation();
  const { selectPatient } = useVoice();
  const asked = location.state?.patientId ? String(location.state.patientId) : "";
  const [patientId, setPatientId] = useState(asked);
  const [seenNavigation, setSeenNavigation] = useState(location.key);
  if (location.key !== seenNavigation) {
    setSeenNavigation(location.key);
    if (asked) setPatientId(asked);
  }
  const [search, setSearch]       = useState("");
  const [tab, setTab]             = useState("diagnoses"); // "diagnoses" | "prescriptions"

  const { data, isLoading, error, refresh } = usePatientRecords(patientId || null);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) => p.fullName?.toLowerCase().includes(q) || String(p.id).includes(q),
    );
  }, [patients, search]);

  const TABS = [
    { id: "diagnoses",     label: "Diagnosis Reports", icon: <FileText size={14} />,  count: data?.diagnoses?.length },
    { id: "labs",          label: "Lab Reports",       icon: <FlaskConical size={14} />, count: data?.labReports?.length },
    { id: "prescriptions", label: "Prescriptions",     icon: <Pill size={14} />,       count: data?.prescriptions?.length },
    { id: "xrays",         label: "X-ray Reports",     icon: <ScanLine size={14} />,   count: data?.xrayReports?.length },
    { id: "clinical",      label: "Vitals & Labs",     icon: <HeartPulse size={14} /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 md:px-8 md:py-8">

        {/* Page header */}
          <div className="relative overflow-hidden rounded-2xl bg-linear-to-r from-blue-700 via-blue-600 to-indigo-600 px-6 py-6 shadow-lg shadow-blue-500/25">
          {/* decorative blobs */}
          <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-white/5 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-10 left-1/3 h-40 w-40 rounded-full bg-indigo-400/20 blur-2xl" />

          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
                <User size={22} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
                  Doctor Portal · Patient Records
                </p>
                <h1 className="mt-0.5 text-xl font-extrabold leading-tight text-white">
                  Patient Profile
                </h1>
                <p className="mt-1 text-sm text-blue-100/80">
                  View saved records, vitals, lab results and visit history for your assigned patients.
                </p>
              </div>
            </div>

            {/* Record type pills */}
            <div className="flex flex-wrap gap-2">
              {[
                { icon: <FileText size={13} />, label: "Diagnoses" },
                { icon: <FlaskConical size={13} />, label: "Lab Reports" },
                { icon: <Pill size={13} />,     label: "Prescriptions" },
                { icon: <ScanLine size={13} />, label: "X-ray Reports" },
              ].map(({ icon, label }) => (
                <span key={label} className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white ring-1 ring-white/20">
                  {icon} {label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Patient selector */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="mb-3 text-sm font-bold text-slate-800">Select a patient</p>
          <div className="relative mb-3">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or ID…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-8 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          {loadingPatients ? (
            <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
          ) : filteredPatients.length === 0 ? (
            <p className="py-3 text-center text-xs text-slate-500">No assigned patients found</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPatients.map((p) => {
                const age = calcAge(p.dateOfBirth);
                const selected = String(p.id) === patientId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setPatientId(String(p.id)); setTab("diagnoses"); selectPatient({ id: p.id, name: p.fullName }); }}
                    className={[
                      "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
                      selected
                        ? "border-blue-400 bg-blue-50 shadow-sm ring-1 ring-blue-300"
                        : "border-slate-200 bg-slate-50 hover:border-blue-200 hover:bg-blue-50/40",
                    ].join(" ")}
                  >
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${selected ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-600"}`}>
                      {p.fullName?.charAt(0)?.toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-800">{p.fullName}</p>
                      <p className="text-xs text-slate-500">{age != null ? `${age} yrs` : "—"} · #{p.id}</p>
                    </div>
                    {selected && (
                      <svg className="ml-auto h-4 w-4 shrink-0 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Records area */}
        {patientId && (
          <>
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-2xl bg-white border border-slate-200" />
                ))}
              </div>
            ) : error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">
                {error}
              </div>
            ) : data ? (
              <>
                <PatientInfoCard patient={data.patient} />

                {/* Refresh */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={refresh}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    Refresh
                  </button>
                </div>

                {/* Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1">
                  {TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      className={[
                        "flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-all",
                        tab === t.id
                          ? "bg-white text-blue-700 shadow-sm ring-1 ring-slate-200"
                          : "text-slate-500 hover:text-slate-700",
                      ].join(" ")}
                    >
                      {t.icon}
                      {t.label}
                      {t.count != null && (
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${tab === t.id ? "bg-blue-100 text-blue-700" : "bg-slate-200 text-slate-500"}`}>
                          {t.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                {/* Tab content */}
                {tab === "diagnoses" && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <FileText size={15} className="text-blue-500" />
                      <p className="text-sm font-bold text-slate-700">
                        {data.diagnoses.length} saved diagnosis report{data.diagnoses.length !== 1 ? "s" : ""}
                      </p>
                    </div>
                    {data.diagnoses.length === 0
                      ? <EmptyHistory label="diagnosis reports" />
                      : data.diagnoses.map((r) => <DiagnosisReportCard key={r.id} report={r} />)}
                  </div>
                )}

                {tab === "labs" && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <FlaskConical size={15} className="text-teal-500" />
                      <p className="text-sm font-bold text-slate-700">
                        {(data.labReports || []).length} verified lab report{(data.labReports || []).length !== 1 ? "s" : ""}
                      </p>
                    </div>
                    {(data.labReports || []).length === 0
                      ? <EmptyHistory label="lab reports" />
                      : data.labReports.map((r) => <LabReportCard key={r.id} report={r} />)}
                  </div>
                )}

                {tab === "prescriptions" && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Pill size={15} className="text-emerald-500" />
                      <p className="text-sm font-bold text-slate-700">
                        {data.prescriptions.length} saved prescription{data.prescriptions.length !== 1 ? "s" : ""}
                      </p>
                    </div>
                    {data.prescriptions.length === 0
                      ? <EmptyHistory label="prescriptions" />
                      : data.prescriptions.map((r) => <PrescriptionCard key={r.id} record={r} />)}
                  </div>
                )}

                {tab === "clinical" && (
                  <div className="space-y-6">
                    <ClinicalDataPanel patientId={patientId} />
                    <LabInterpretationPanel patientId={patientId} />
                  </div>
                )}

                {tab === "xrays" && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <ScanLine size={15} className="text-indigo-500" />
                      <p className="text-sm font-bold text-slate-700">
                        {(data.xrayReports || []).length} saved X-ray report{(data.xrayReports || []).length !== 1 ? "s" : ""}
                      </p>
                    </div>
                    {(data.xrayReports || []).length === 0
                      ? <EmptyHistory label="X-ray reports" />
                      : (data.xrayReports || []).map((r) => <XrayReportCard key={r.id} report={r} />)}
                  </div>
                )}
              </>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
