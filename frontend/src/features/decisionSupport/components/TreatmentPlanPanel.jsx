import { useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { getTreatmentPlan } from "../services/decisionSupportService";
import { useRequest } from "../hooks/useRequest";
import { TreatmentPlanWithAi } from "./TreatmentPlanWithAi";

const MIN_DIAGNOSIS = 2;
const MAX_DIAGNOSIS = 200;

// An AI diagnosis can be long; the server accepts 2-200 characters.
const tidyDiagnosis = (text) => String(text ?? "").trim().slice(0, MAX_DIAGNOSIS);

const pregnancyBody = (value) => (value === "yes" ? { isPregnant: true } : value === "no" ? { isPregnant: false } : {});

/**
 * Loads and shows the guideline plan for one patient and one diagnosis or condition. `selection` is
 * `{ diagnosis }` or `{ conditionId }`. Collapsed until asked for, so the safety checks only run on demand,
 * and re-run each time it is opened so a stale safety verdict is never shown.
 */
export function TreatmentPlanPanel({ patientId, selection, label = "Show guideline treatment" }) {
  const [openCount, setOpenCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [pregnancy, setPregnancy] = useState("unknown");

  const body = { ...(selection.conditionId ? { conditionId: selection.conditionId } : { diagnosis: tidyDiagnosis(selection.diagnosis) }), ...pregnancyBody(pregnancy) };
  const usable = selection.conditionId || tidyDiagnosis(selection.diagnosis).length >= MIN_DIAGNOSIS;
  const key = open && patientId && usable ? `${patientId}|${JSON.stringify(body)}|${openCount}` : null;
  const { data, error, isLoading } = useRequest(key, (token) => getTreatmentPlan(token, patientId, body));

  const toggle = () => {
    if (!open) setOpenCount((n) => n + 1);
    setOpen((v) => !v);
  };

  return (
    <div>
      <Button variant="secondary" onClick={toggle} aria-expanded={open}>
        {open ? "Hide guideline treatment" : label}
      </Button>
      {open ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
          {!usable ? <p className="text-sm text-slate-500">There is no diagnosis text to look up.</p> : null}
          {isLoading ? <p className="text-sm text-slate-500">Checking the guideline against this patient...</p> : null}
          {error ? (
            <Alert tone="error" title="Could not build the plan">
              {error.message || "Request failed"}
            </Alert>
          ) : null}
          {data ? (
            <TreatmentPlanWithAi key={key} patientId={patientId} selection={body} plan={data.plan} pregnancy={pregnancy} onPregnancyChange={setPregnancy} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
