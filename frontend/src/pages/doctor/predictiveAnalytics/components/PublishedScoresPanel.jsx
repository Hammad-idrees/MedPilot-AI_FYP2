import { CategoryBadge, Panel } from "./riskUi";
import { describeValue } from "./riskProfileFields";
import { formatDate } from "./riskFormat";

const INPUT_LABELS = {
  age: "Age",
  sex: "Sex",
  waistCm: "Waist",
  physicalActivity: "Activity",
  familyHistoryDiabetes: "Parents with diabetes",
  smokingStatus: "Smoking",
  onBpTreatment: "Blood pressure medicine",
  hasDiabetes: "Known diabetes",
  creatinine: "Creatinine",
  uacr: "UACR",
  totalCholesterol: "Total cholesterol",
  hdl: "HDL",
  systolicBp: "Systolic BP",
  bmi: "BMI",
  everOnBpMedication: "Ever on blood pressure medicine",
  everHighGlucose: "Ever high glucose",
  activeThirtyMinDaily: "30 minutes of activity daily",
  fruitVegDaily: "Vegetables or fruit daily",
  familyHistoryDiabetesDegree: "Relatives with diabetes",
};

const UNITS = { creatinine: "mg/dL", uacr: "mg/g", totalCholesterol: "mg/dL", hdl: "mg/dL", systolicBp: "mmHg", age: "years", bmi: "kg/m2" };

// An input that has a date shows it, and an old one says so, so a years-old result is never read as current.
const inputText = ({ name, value }, inputDates) => {
  const when = inputDates?.[name];
  const dated = when ? ` (${formatDate(when.date)}${when.stale ? ", old" : ""})` : "";
  return `${INPUT_LABELS[name] ?? name} ${UNITS[name] ? `${value} ${UNITS[name]}` : describeValue(name, value)}${dated}`;
};

function Result({ score }) {
  if (score.status === "ok") {
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-2xl font-extrabold text-slate-900">
          {score.value} <span className="text-xs font-semibold text-slate-500">{score.unit}</span>
        </span>
        <span className="text-sm font-semibold text-slate-700">{score.category}</span>
        {score.level ? <CategoryBadge category={score.level} /> : null}
      </div>
    );
  }
  if (score.status === "not_applicable") {
    return (
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
        <span className="font-bold">Not applicable.</span> {score.reason}
      </p>
    );
  }
  return <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Not calculated: some inputs are missing, so no value is shown.</p>;
}

function Missing({ items }) {
  if (!items?.length) return null;
  return (
    <div className="text-xs text-slate-700">
      <p className="font-bold">Missing</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {items.map((m) => (
          <li key={m.name}>
            {m.label}: <span className="text-slate-500">{m.where}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScoreCard({ score }) {
  const details = score.details;
  return (
    <article aria-label={score.name} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h4 className="text-sm font-extrabold text-slate-900">{score.name}</h4>
      <Result score={score} />

      {score.id === "kfre" && score.status === "ok" ? (
        <p className="text-xs text-slate-600">
          Kidney failure risk: {details.twoYearPercent}% in 2 years, {details.fiveYearPercent}% in 5 years (eGFR {details.egfr}{details.egfrEquation ? `, ${details.egfrEquation}` : ""}).
        </p>
      ) : null}

      {score.id === "findrisc" && score.status === "ok" ? (
        <p className="text-xs text-slate-600">
          Published 10-year risk of type 2 diabetes for this score: about {details.tenYearRiskPercent}% ({details.riskBasis}). Treat it as an upper estimate: it
          may over-state risk outside Finland.
        </p>
      ) : null}

      <Missing items={score.missingInputs} />

      {score.stale ? (
        <p role="note" className="rounded-lg bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800">
          <span className="font-bold">Old result.</span> {score.staleNote}
        </p>
      ) : null}

      {score.inputsUsed?.length > 0 ? (
        <p className="text-xs text-slate-600">
          <span className="font-bold">Used:</span> {score.inputsUsed.map((input) => inputText(input, score.inputDates)).join(", ")}
        </p>
      ) : null}

      {score.notes?.map((note) => (
        <p key={note} className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {note}
        </p>
      ))}

      <p className="text-xs text-slate-600">
        <span className="font-bold">Limits:</span> {score.limits}
      </p>
      <p className="text-[11px] text-slate-500">Source: {score.source}</p>
    </article>
  );
}

export function PublishedScoresPanel({ scores, isLoading = false, error = null, preview = false }) {
  if (error) {
    return (
      <Panel title="Published scores">
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      </Panel>
    );
  }
  if ((!Array.isArray(scores) || scores.length === 0) && isLoading) {
    return (
      <Panel title="Published scores">
        <div aria-busy="true" className="h-24 animate-pulse rounded-xl bg-slate-100" />
      </Panel>
    );
  }
  if (!Array.isArray(scores) || scores.length === 0) return null;
  return (
    <Panel title="Published scores">
      {preview ? (
        <p className="mb-3 text-xs font-semibold text-slate-600">
          Calculated now from the record and the risk profile above. No model was run and nothing was saved; the scores update when you save the profile.
        </p>
      ) : null}
      <p className="mb-4 text-xs text-slate-500">
        Scores from published studies, calculated from recorded values only. A missing value is listed, never assumed. A raised result can lift the
        matching condition card above, but a published score never lowers one.
      </p>
      <div className="grid gap-4 md:grid-cols-2" role="list" aria-label="Published scores">
        {scores.map((score) => (
          <div key={score.id} role="listitem">
            <ScoreCard score={score} />
          </div>
        ))}
      </div>
    </Panel>
  );
}
