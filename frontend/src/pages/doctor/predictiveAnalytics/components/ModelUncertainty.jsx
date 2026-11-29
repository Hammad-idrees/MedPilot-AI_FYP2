import { percent } from "./riskFormat";

const AMBER_NOTE = "rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-800";

const range = (interval) => `${percent(interval.low)} to ${percent(interval.high)}`;

// "about 34%, plausible range 27% to 42%". The interval reflects model uncertainty only; the text says so.
export function IntervalLine({ ml }) {
  const interval = ml?.probabilityInterval;
  if (!interval) return null;
  const level = interval.level ? `${Math.round(interval.level * 100)}%` : null;
  return (
    <p className="text-xs text-slate-600" data-testid="score-interval">
      About {percent(ml.probability)}, plausible range <b className="text-slate-800">{range(interval)}</b>
      {level ? ` (${level} interval)` : ""}. This shows how much the estimate depends on the training patients, not whether this patient resembles them.
    </p>
  );
}

// Which inputs were estimated. Older engines only send labels, so both shapes are handled.
export function EstimatedInputs({ ml }) {
  const items = ml?.imputedInputs?.length ? ml.imputedInputs : (ml?.imputed ?? []).map((label) => ({ label, estimate: null }));
  if (items.length === 0) return null;
  const names = items.map((item) => item.label);
  const verb = names.length === 1 ? "was" : "were";
  const estimates = items.filter((item) => item.estimate != null).map((item) => `${item.label} ${item.estimate}`);

  return (
    <div className={AMBER_NOTE}>
      <p>
        {names.join(", ")} {verb} not measured, so the score may be less reliable.
        {estimates.length > 0 ? ` The model estimated ${estimates.join(", ")} from the other values.` : ""}
      </p>
      {ml.imputationRange && (
        <p className="mt-1 font-normal">With real values typical of similar training patients, the score would range from {range(ml.imputationRange)}. A measured result is better than an estimate.</p>
      )}
    </div>
  );
}

// An independent population model shown beside the main score. It never changes the category.
export function CrossCheck({ ml }) {
  const check = ml?.crossCheck;
  if (!check) return null;
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-600" aria-label="Population cross-check">
      <p className="font-bold text-slate-700">Cross-check: {check.label}</p>
      {check.status === "ok" ? (
        <>
          <p className="mt-0.5">
            About <b className="text-slate-800">{percent(check.probability)}</b>
            {check.probabilityInterval ? `, plausible range ${range(check.probabilityInterval)}` : ""}.
          </p>
          <p className="mt-0.5 text-[11px]">
            Trained on US survey data ({check.model.rows} adults) for disease that is already present. It does not change the category above and has not been checked on Pakistani patients.
          </p>
        </>
      ) : (
        <p className="mt-0.5">Not calculated: {check.message}</p>
      )}
    </div>
  );
}

// Calibration and external-validation lines from the model card, worded as the engine wrote them.
export function ValidationSummary({ model }) {
  const lines = model?.externalValidation ?? [];
  const calibration = model?.calibration;
  if (lines.length === 0 && !calibration?.calibrationSlope) return null;
  return (
    <div className="space-y-1.5" aria-label="Validation on other data">
      {calibration?.calibrationSlope != null && (
        <p>
          Calibration in cross-validation: slope {calibration.calibrationSlope}, intercept {calibration.calibrationIntercept}, Brier {calibration.brier}. A slope of 1 and an intercept of 0 are ideal.
        </p>
      )}
      {lines.length > 0 && <p className="font-bold text-slate-700">Tested on other data (not Pakistani):</p>}
      <ul className="list-disc space-y-1 pl-4">
        {lines.map((line) => (
          <li key={line.test}>
            <b>{line.test}:</b> {line.result}
          </li>
        ))}
      </ul>
    </div>
  );
}
