import { useState } from "react";
import { BookOpenCheck, ClipboardList } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { getTreatmentPlan, listGuidelines } from "../../../features/decisionSupport/services/decisionSupportService";
import { useRequest } from "../../../features/decisionSupport/hooks/useRequest";
import { ReviewBanner } from "../../../features/decisionSupport/components/ReviewBanner";
import { TreatmentPlanWithAi } from "../../../features/decisionSupport/components/TreatmentPlanWithAi";
import { GuidelineLibrary } from "../../../features/guidelineLibrary/components/GuidelineLibrary";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const TABS = [
  { id: "plans", label: "Treatment plans", icon: ClipboardList },
  { id: "library", label: "Guideline library", icon: BookOpenCheck },
];

function TreatmentPlans() {
  const { patients } = useMyAssignedPatients();
  const catalogue = useRequest("guidelines", listGuidelines);
  const [patientId, setPatientId] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [pregnancy, setPregnancy] = useState("unknown");

  const body = { conditionId, ...(pregnancy === "yes" ? { isPregnant: true } : pregnancy === "no" ? { isPregnant: false } : {}) };
  const key = patientId && conditionId ? `plan|${patientId}|${JSON.stringify(body)}` : null;
  const plan = useRequest(key, (token) => getTreatmentPlan(token, patientId, body));

  const guidelines = catalogue.data?.guidelines ?? [];
  const reviewed = guidelines.filter((g) => g.reviewed).length;

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-500">
        Choose a patient and a condition to see the guideline regimens, each already checked against that patient&apos;s allergies, medicines and kidney
        function. {guidelines.length ? `${guidelines.length} conditions available${reviewed ? `, ${reviewed} reviewed by a clinician` : ""}.` : null}
      </p>

      {/* true of the built-in guidelines; each plan also says whether its own guideline was reviewed */}
      {guidelines.length === 0 || reviewed < guidelines.length ? <ReviewBanner reviewStatus={catalogue.data?.reviewStatus} /> : null}

      {catalogue.error ? (
        <Alert tone="error" title="Could not load the guidelines">
          {catalogue.error.message || "Request failed"}
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-slate-600">Patient</span>
          <select
            className={fieldClass}
            value={patientId}
            onChange={(e) => {
              setPatientId(e.target.value);
              setPregnancy("unknown");
            }}
          >
            <option value="">Choose a patient</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-slate-600">Condition</span>
          <select className={fieldClass} value={conditionId} onChange={(e) => setConditionId(e.target.value)}>
            <option value="">Choose a condition</option>
            {guidelines.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.reviewed ? " ✓ reviewed" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!key ? <p className="text-sm text-slate-500">Choose both to see the plan.</p> : null}
      {plan.isLoading ? <p className="text-sm text-slate-500">Checking the guideline against this patient...</p> : null}
      {plan.error ? (
        <Alert tone="error" title="Could not build the plan">
          {plan.error.message || "Request failed"}
        </Alert>
      ) : null}
      {plan.data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <TreatmentPlanWithAi key={key} patientId={patientId} selection={body} plan={plan.data.plan} pregnancy={pregnancy} onPregnancyChange={setPregnancy} />
        </div>
      ) : null}
    </div>
  );
}

export function DoctorGuidelinesPage() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState("plans");

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className={`mx-auto w-full space-y-5 px-4 py-7 md:px-8 ${tab === "library" ? "max-w-7xl" : "max-w-4xl"}`}>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Treatment guidelines</h1>
          <p className="mt-1 text-sm text-slate-500">Approved regimens checked against each patient, with AI advice, and a library where AI-drafted guidelines are reviewed.</p>
        </div>

        <div role="tablist" aria-label="Treatment guidelines" className="inline-flex rounded-xl bg-slate-100 p-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {tab === "plans" ? <TreatmentPlans /> : <GuidelineLibrary />}
      </main>
    </div>
  );
}
