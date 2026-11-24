import { useState } from "react";
import { Alert } from "../../../../components/ui/Alert";
import { Button } from "../../../../components/ui/Button";
import { PerformanceSummary } from "../../../../features/predictive/components/PerformanceSummary";
import { adjustmentExamples } from "../../../../features/predictive/settingsDraft";
import { ConfirmDialog } from "./ConfirmDialog";

const fixed = (v) => (v == null ? "not shown" : String(v));
const range = (interval) => (interval ? ` (95% interval ${fixed(interval.low)} to ${fixed(interval.high)})` : "");

function Numbers({ title, values }) {
  return (
    <tr className="border-t border-slate-100">
      <th scope="row" className="py-1 pr-3 text-left font-semibold text-slate-700">{title}</th>
      {values.map((v, i) => <td key={i} className="py-1 pr-3">{fixed(v)}</td>)}
    </tr>
  );
}

function Proposal({ rec }) {
  const apparent = rec.apparent;
  const cv = rec.crossValidated;
  return (
    <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-3 text-xs text-slate-700" data-testid="proposal">
      <p>
        <b>Proposal {rec.id}</b>: {rec.kind === "intercept" ? "intercept only (one shift)" : "intercept and slope"}, fitted on {rec.nEvents} patients with a later abnormal result and {rec.nNonEvents} with none.
      </p>
      <p>
        Shift on the log-odds scale: <b>{fixed(Math.round(rec.intercept * 1000) / 1000)}</b>{range(rec.interval?.intercept)}.
        {rec.kind === "intercept_slope" ? ` Slope: ${fixed(Math.round(rec.slope * 1000) / 1000)}${range(rec.interval?.slope)}.` : ""}
      </p>
      <p>In practice, a model score of {adjustmentExamples(rec)}.</p>
      <table className="w-full text-left">
        <caption className="pb-1 text-left text-[11px] font-semibold text-slate-500">Before and after, on the same patients</caption>
        <thead className="text-[10px] uppercase tracking-wider text-slate-500">
          <tr>
            <th scope="col" className="py-1 pr-3">Measure</th>
            <th scope="col" className="py-1 pr-3">Before (apparent)</th>
            <th scope="col" className="py-1 pr-3">After (apparent)</th>
            <th scope="col" className="py-1 pr-3">Before (cross-validated)</th>
            <th scope="col" className="py-1">After (cross-validated)</th>
          </tr>
        </thead>
        <tbody>
          <Numbers title="Calibration intercept" values={[apparent?.before.calibrationIntercept, apparent?.after.calibrationIntercept, cv?.interceptBefore, cv?.interceptAfter]} />
          <Numbers title="Calibration slope" values={[apparent?.before.calibrationSlope, apparent?.after.calibrationSlope, cv?.slopeBefore, cv?.slopeAfter]} />
          <Numbers title="Brier score (lower is better)" values={[apparent?.before.brier, apparent?.after.brier, cv?.brierBefore, cv?.brierAfter]} />
        </tbody>
      </table>
      <p className="text-[11px] text-slate-600">
        A single later abnormal test is not a diagnosis: ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease.
        Apparent figures use the patients the adjustment was fitted on, so they flatter it. The cross-validated figures fit on some patients and score the others and are the fairer guide.
        The adjustment applies to the model score only, never to guideline or published-score results.
      </p>
    </div>
  );
}

function ConditionCalibration({ item, busy, onPropose, onActivate, onRetire }) {
  const label = { diabetes: "Type 2 diabetes", heart: "Heart disease", kidney: "Chronic kidney disease" }[item.condition];
  if (!item.supported) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-4" aria-label={`${label} calibration`}>
        <h4 className="text-sm font-extrabold text-slate-900">{label}</h4>
        <p className="mt-1 text-xs text-slate-600">{item.reason}</p>
      </section>
    );
  }
  const { eligibility } = item;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4" aria-label={`${label} calibration`}>
      <h4 className="text-sm font-extrabold text-slate-900">{label}</h4>

      {item.active ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900" data-testid="active-recalibration">
          <p>
            <b>Active</b>: adjustment {item.active.id} since {new Date(item.active.activatedAt).toLocaleDateString()}. A model score of {adjustmentExamples(item.active)}.
          </p>
          <Button variant="secondary" className="mt-2" disabled={busy !== null} onClick={() => onRetire(item.active, "Retire")}>
            {busy === `retire:${item.active.id}` ? "Retiring…" : "Retire (back to the model's own scores)"}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-slate-600">No adjustment is active: doctors see the model&apos;s own scores.</p>
      )}

      {item.proposed && (
        <>
          <Proposal rec={item.proposed} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy !== null} onClick={() => onActivate(item.proposed)}>Activate…</Button>
            <Button variant="secondary" disabled={busy !== null} onClick={() => onRetire(item.proposed, "Discard")}>Discard proposal</Button>
          </div>
        </>
      )}

      <div className="space-y-1">
        <Button variant="secondary" disabled={busy !== null || eligibility.kinds.length === 0} onClick={() => onPropose(item.condition)}>
          {busy === `propose:${item.condition}` ? "Fitting…" : item.proposed ? "Propose again" : "Propose an adjustment"}
        </Button>
        {eligibility.reason && <p className="text-xs text-slate-600" data-testid="eligibility-reason">{eligibility.reason}</p>}
        <p className="text-[11px] text-slate-500">
          Needs {eligibility.requirements.intercept} patients with a later abnormal result and {eligibility.requirements.intercept} with none for a shift, and {eligibility.requirements.intercept_slope} of each to also adjust the slope.
          Now: {eligibility.counts.confirmed} with a later abnormal result, {eligibility.counts.notConfirmed} with none.
          The 100 + 100 minimum is borrowed from the model-validation literature (it is not an updating-specific rule), and even 100 + 100 leaves the shift uncertain by roughly a third in odds either way.
        </p>
      </div>

      {item.recentlyRetired.length > 0 && (
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold text-blue-700">Earlier adjustments</summary>
          <ul className="mt-1 list-disc pl-5">
            {item.recentlyRetired.map((r) => (
              <li key={r.id}>#{r.id} ({r.kind}), retired {r.deactivatedAt ? new Date(r.deactivatedAt).toLocaleDateString() : ""}{r.notes ? `: ${r.notes}` : ""}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function CalibrationSection({ performance, recalibration }) {
  const [pending, setPending] = useState(null);
  const { status, busy, error, notice, propose, activate, retire } = recalibration;

  const confirm = async () => {
    const target = pending;
    if (target.kind === "activate") await activate(target.rec.id);
    else await retire(target.rec.id);
    setPending(null);
  };

  return (
    <div className="space-y-4">
      {performance.error && <Alert tone="error">{performance.error}</Alert>}
      {performance.data && <PerformanceSummary performance={performance.data} />}

      <h3 className="pt-2 text-sm font-bold text-slate-800">Local recalibration</h3>
      <p className="text-xs text-slate-600">
        When this clinic&apos;s own outcomes show a model&apos;s scores run too high or too low, an adjustment can be proposed from them, checked here, and activated. It is versioned, audit-logged and can be retired at any time.
      </p>
      {status.error && <Alert tone="error">{status.error}</Alert>}
      {error && <Alert tone="error" title="That did not work">{error}</Alert>}
      {notice && <Alert tone="info">{notice}</Alert>}
      {status.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {status.data?.conditions.map((item) => (
        <ConditionCalibration
          key={item.condition}
          item={item}
          busy={busy}
          onPropose={propose}
          onActivate={(rec) => setPending({ kind: "activate", rec })}
          onRetire={(rec, verb) => setPending({ kind: "retire", rec, verb })}
        />
      ))}

      {pending?.kind === "activate" && (
        <ConfirmDialog title="Activate this adjustment?" confirmLabel="Activate" busy={busy !== null} onConfirm={confirm} onCancel={() => setPending(null)}>
          <p>From the next assessment, every doctor sees adjusted {pending.rec.condition} scores. A model score of {adjustmentExamples(pending.rec)}.</p>
          <p>The original score is kept and shown, and guideline results are not affected. You can retire it later.</p>
        </ConfirmDialog>
      )}
      {pending?.kind === "retire" && (
        <ConfirmDialog title={`${pending.verb} this adjustment?`} confirmLabel={pending.verb} busy={busy !== null} onConfirm={confirm} onCancel={() => setPending(null)}>
          <p>{pending.verb === "Retire" ? "Doctors will see the model's own scores again from the next assessment." : "The proposal will be discarded."}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
