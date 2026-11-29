// Shadow-mode performance of the risk models in this clinic, shared by the doctor panel and the administrator's
// calibration section. It shows what the server reports and nothing more: a figure the server withheld (too few
// patients) is never filled in here, and the caveats are always shown.

const rate = (value) => (value == null ? "not shown" : `${Math.round(value * 100)}%`);
const num = (value) => (value == null ? "not shown" : String(value));
const withInterval = (value, interval) => (interval ? `${num(value)} (95% interval ${num(interval.low)} to ${num(interval.high)})` : num(value));

const EXCLUSIONS = [
  ["already_diagnosed", "already met the outcome when assessed (not counted as a prediction that came true)"],
  ["no_follow_up", "no later test in the record (not counted as negative)"],
  ["no_probability", "the model gave no score"],
  ["duplicate_of_patient", "a later assessment of a patient who is already counted"],
];

function Exclusions({ counts }) {
  const items = EXCLUSIONS.filter(([key]) => counts?.[key] > 0);
  if (items.length === 0) return null;
  return (
    <p className="text-[11px] text-slate-500">
      Left out: {items.map(([key, text]) => `${counts[key]} ${text}`).join("; ")}.
    </p>
  );
}

function Metrics({ metrics }) {
  if (metrics.status !== "ok") {
    return <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">{metrics.message}</p>;
  }
  return (
    <dl className="grid gap-2 text-xs sm:grid-cols-3">
      <div>
        <dt className="font-semibold text-slate-500">Discrimination (AUROC)</dt>
        <dd className="font-bold text-slate-800">{withInterval(metrics.auroc.value, metrics.auroc.interval)}</dd>
      </div>
      <div>
        <dt className="font-semibold text-slate-500">Calibration slope (1 is ideal)</dt>
        <dd className="font-bold text-slate-800">{withInterval(metrics.calibrationSlope.value, metrics.calibrationSlope.interval)}</dd>
      </div>
      <div>
        <dt className="font-semibold text-slate-500">Calibration intercept (0 is ideal)</dt>
        <dd className="font-bold text-slate-800">{withInterval(metrics.calibrationIntercept.value, metrics.calibrationIntercept.interval)}</dd>
      </div>
    </dl>
  );
}

function Descriptive({ descriptive }) {
  if (descriptive.message) return <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">{descriptive.message}</p>;
  const higher = descriptive.difference > 0;
  return (
    <p className="text-xs text-slate-700" data-testid="calibration-in-the-large">
      On average the model scored <b>{rate(descriptive.meanPredicted)}</b> and <b>{rate(descriptive.observedRate)}</b> had a later abnormal result
      {descriptive.observedInterval ? ` (95% interval ${rate(descriptive.observedInterval.low)} to ${rate(descriptive.observedInterval.high)})` : ""}.
      {Math.abs(descriptive.difference) >= 0.05 ? ` The scores run ${higher ? "higher" : "lower"} than what was observed.` : " The two are close."}
    </p>
  );
}

function BandTable({ condition }) {
  return (
    <table className="w-full text-left text-xs">
      <caption className="pb-1 text-left text-[11px] font-semibold text-slate-500">Observed rate by the model&apos;s own band (current thresholds)</caption>
      <thead className="text-[10px] uppercase tracking-wider text-slate-500">
        <tr>
          <th scope="col" className="py-1 pr-2">Band</th>
          <th scope="col" className="py-1 pr-2">Score</th>
          <th scope="col" className="py-1 pr-2">Patients</th>
          <th scope="col" className="py-1 pr-2">Later abnormal</th>
          <th scope="col" className="py-1 pr-2">Observed rate</th>
          <th scope="col" className="py-1">Mean score</th>
        </tr>
      </thead>
      <tbody>
        {condition.byBand.map((row) => (
          <tr key={row.band} className="border-t border-slate-100">
            <th scope="row" className="py-1 pr-2 font-semibold capitalize text-slate-700">{row.band}</th>
            <td className="py-1 pr-2 text-slate-600">{row.range}</td>
            <td className="py-1 pr-2">{row.n}</td>
            <td className="py-1 pr-2">{row.confirmed}</td>
            <td className="py-1 pr-2">
              {row.observedRate === undefined ? "too few to show" : `${rate(row.observedRate)} (${rate(row.observedInterval?.low)} to ${rate(row.observedInterval?.high)})`}
            </td>
            <td className="py-1">{row.meanPredicted === undefined ? "too few to show" : rate(row.meanPredicted)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Groups({ bins }) {
  if (!bins) return null;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-semibold text-blue-700">By groups of equal size</summary>
      <table className="mt-1 w-full text-left">
        <caption className="sr-only">Mean score and observed rate in groups of patients ordered by score</caption>
        <thead className="text-[10px] uppercase tracking-wider text-slate-500">
          <tr>
            <th scope="col">Group</th>
            <th scope="col">Patients</th>
            <th scope="col">Mean score</th>
            <th scope="col">Observed rate</th>
          </tr>
        </thead>
        <tbody>
          {bins.map((bin, i) => (
            <tr key={i} className="border-t border-slate-100">
              <th scope="row" className="font-semibold">{i + 1}</th>
              <td>{bin.n}</td>
              <td>{rate(bin.meanPredicted)}</td>
              <td>{rate(bin.observed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function ConditionPerformance({ condition }) {
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4" aria-label={`${condition.label} performance`}>
      <h4 className="text-sm font-extrabold text-slate-900">{condition.label}</h4>
      {!condition.supported ? (
        <p className="text-xs text-slate-600">{condition.reason}</p>
      ) : (
        <>
          <p className="text-xs text-slate-700" data-testid="outcome-counts">
            <b>{condition.n}</b> patient{condition.n === 1 ? "" : "s"} with follow-up: <b>{condition.confirmed}</b> with a later abnormal result, <b>{condition.notConfirmed}</b> with no later abnormal result.
            {Number.isFinite(condition.repeatAbnormal) && ` Stricter count: ${condition.repeatAbnormal} with a repeat abnormal result.`}
          </p>
          {condition.definition && <p className="text-[11px] text-slate-500">{condition.definition}</p>}
          <Exclusions counts={condition.counts} />
          <Metrics metrics={condition.metrics} />
          <Descriptive descriptive={condition.descriptive} />
          {condition.descriptive.message ? null : <BandTable condition={condition} />}
          <Groups bins={condition.descriptive.bins} />
        </>
      )}
    </section>
  );
}

export function PerformanceSummary({ performance }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">
        {performance.scope === "clinic" ? "All patients in the clinic" : "Your assigned patients"}, assessments at least {performance.followUpWindowDays} days old, compared with
        later structured results in the record. No patient is named here.
      </p>
      {performance.conditions.map((condition) => (
        <ConditionPerformance key={condition.key} condition={condition} />
      ))}
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <p className="font-bold">Read these figures with care</p>
        <ul className="mt-1 list-disc space-y-1 pl-4">
          {performance.caveats.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
