import { useMemo, useState } from "react";
import { Bot, Sparkles } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../auth/context/AuthContext";
import { getTreatmentAdvice, suggestTreatment } from "../services/decisionSupportService";
import { TreatmentPlanView } from "./TreatmentPlanView";
import { TreatmentComparison } from "./TreatmentComparison";
import { COMPARABLE_GUIDELINES } from "./comparisonFormat";

function AiButton({ onClick, busy, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:from-violet-700 hover:to-indigo-700 disabled:cursor-wait disabled:opacity-70"
    >
      <Sparkles size={16} aria-hidden="true" />
      {busy ? "Asking the AI…" : children}
    </button>
  );
}

function List({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h5 className="text-xs font-semibold text-violet-900">{title}</h5>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

// Way 1: the AI's advice on which regimens fit this patient.
function AdviceCard({ advice, plan }) {
  const labels = new Map(plan.regimens.map((r) => [r.id, r.label]));
  return (
    <section aria-label="AI advice" className="space-y-3 rounded-2xl border border-violet-200 bg-violet-50/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Bot size={18} className="text-violet-700" aria-hidden="true" />
        <h4 className="text-sm font-semibold text-violet-900">AI advice for this patient</h4>
        <span className="ml-auto text-[11px] text-violet-700">{advice.model}</span>
      </div>
      {advice.recommendedRegimenIds.length ? (
        <p className="text-sm font-semibold text-slate-900">
          Recommended: {advice.recommendedRegimenIds.map((id) => labels.get(id) ?? id).join(" + ")}
        </p>
      ) : (
        <p className="text-sm font-semibold text-slate-900">The AI recommends none of these regimens as they stand.</p>
      )}
      {advice.summary ? <p className="text-sm leading-relaxed text-slate-700">{advice.summary}</p> : null}
      {advice.overriddenBySafetyCheck?.length ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 ring-1 ring-inset ring-rose-200">
          The AI favoured {advice.overriddenBySafetyCheck.map((id) => labels.get(id) ?? id).join(", ")}, but MedPilot&apos;s safety check blocks it for
          this patient, so it is not recommended.
        </p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-3">
        <List title="Adjust for this patient" items={advice.adjustments} />
        <List title="Monitor" items={advice.monitoringFocus} />
        <List title="Would change the advice" items={advice.missingInformation} />
      </div>
      <p className="text-[11px] text-violet-800/80">{advice.note} Each regimen below shows the AI&apos;s verdict next to its safety-check result.</p>
    </section>
  );
}

/**
 * A treatment plan with the AI around it, called only when the doctor clicks (each call is billed):
 *   matched plan   -> "Which regimen fits this patient?" (way 1)
 *   no guideline   -> "Ask AI for a suggested plan" (way 2), shown with the same safety checks
 * Give it a `key` that changes with the patient and selection so a previous answer is never shown for a new one.
 */
export function TreatmentPlanWithAi({ patientId, selection, plan, pregnancy, onPregnancyChange }) {
  const { token } = useAuth();
  const [advice, setAdvice] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (call, setter) => {
    setBusy(true);
    setError(null);
    try {
      setter(await call());
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  // `advice` is the response: { advice, plan }
  const verdicts = useMemo(() => (advice ? new Map(advice.advice.regimens.map((v) => [v.regimenId, v])) : null), [advice]);
  // the advice was given on a freshly rebuilt plan: show that one so verdicts and safety results match
  const shownPlan = advice?.plan ?? plan;

  const canSuggest = !plan.matched && !plan.withheld && plan.aiSuggestionAvailable && selection.diagnosis;

  return (
    <div className="space-y-4">
      {plan.matched && !advice ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-violet-300 bg-white px-4 py-3">
          <AiButton busy={busy} onClick={() => run(() => getTreatmentAdvice(token, patientId, selection), setAdvice)}>
            Which regimen fits this patient?
          </AiButton>
          <p className="text-xs text-slate-500">The AI compares the approved regimens with this patient&apos;s record. About $0.02 per request.</p>
        </div>
      ) : null}
      {advice ? <AdviceCard advice={advice.advice} plan={shownPlan} /> : null}

      {error ? (
        <Alert tone="error" title="The AI could not answer">
          {error.message || "Request failed"}
        </Alert>
      ) : null}

      <TreatmentPlanView plan={shownPlan} pregnancy={pregnancy} onPregnancyChange={onPregnancyChange} verdicts={verdicts} />

      {shownPlan.matched && !shownPlan.aiGenerated && COMPARABLE_GUIDELINES.includes(shownPlan.guideline?.id) ? (
        <TreatmentComparison patientId={patientId} conditionId={shownPlan.guideline.id} pregnancy={pregnancy} />
      ) : null}

      {canSuggest && !suggestion ? (
        <div className="space-y-2 rounded-xl border border-dashed border-violet-300 bg-white px-4 py-3">
          <AiButton busy={busy} onClick={() => run(() => suggestTreatment(token, patientId, selection), setSuggestion)}>
            Ask AI for a suggested plan
          </AiButton>
          <p className="text-xs text-slate-500">
            The AI may only use drugs MedPilot can safety-check, and every regimen is checked against this patient. It is a suggestion, not a reviewed
            guideline. About $0.03 per request.
          </p>
        </div>
      ) : null}
      {suggestion ? (
        <section aria-label="AI suggested plan" className="rounded-2xl border-2 border-violet-200 p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-violet-900">
            <Bot size={18} aria-hidden="true" /> AI-suggested plan <span className="font-normal text-violet-700">({suggestion.plan.model})</span>
          </p>
          <TreatmentPlanView plan={suggestion.plan} />
        </section>
      ) : null}
    </div>
  );
}
