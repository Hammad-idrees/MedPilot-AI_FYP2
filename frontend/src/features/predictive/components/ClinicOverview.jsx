import { useClinicDashboard } from "../hooks/useRiskSettings";
import { RateList } from "./RateRow";
import { RiskCategoryTable } from "./RiskCategoryTable";

function Card({ title, children }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      {children}
    </section>
  );
}

const count = (cell) => (cell.suppressed ? "hidden (fewer than 5)" : cell.value);

function CareGapTable({ gaps }) {
  return (
    <table className="w-full text-left text-xs text-slate-700">
      <caption className="sr-only">Open care gaps by rule</caption>
      <thead>
        <tr className="text-slate-500">
          <th scope="col" className="py-1 pr-3 font-bold">Check</th>
          <th scope="col" className="py-1 pr-3 font-bold">Patients it applies to</th>
          <th scope="col" className="py-1 pr-3 font-bold">Overdue</th>
          <th scope="col" className="py-1 font-bold">Due soon</th>
        </tr>
      </thead>
      <tbody>
        {gaps.map((gap) => (
          <tr key={gap.ruleId} className="border-t border-slate-100">
            <th scope="row" className="py-1.5 pr-3 font-semibold">{gap.label}</th>
            <td className="py-1.5 pr-3">{gap.applies == null ? "hidden (fewer than 5)" : gap.applies}</td>
            <td className="py-1.5 pr-3">{gap.overdue.suppressed ? "hidden" : `${gap.overdue.numerator} of ${gap.overdue.denominator}`}</td>
            <td className="py-1.5">{gap.dueSoon.suppressed ? "hidden" : `${gap.dueSoon.numerator} of ${gap.dueSoon.denominator}`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Performance({ data }) {
  const { modelPerformance, recalibration } = data;
  return (
    <div className="space-y-2 text-xs text-slate-700">
      <p>{modelPerformance.note}</p>
      <ul className="space-y-1" aria-label="Patients with a later result, by condition">
        {modelPerformance.conditions.map((c) => (
          <li key={c.key}>
            <span className="font-semibold">{c.label}:</span>{" "}
            {c.supported ? `${c.suppressed ? "fewer than 5" : c.patientsWithFollowUp} patients with a usable later result. ${c.message}` : c.reason}
          </li>
        ))}
      </ul>
      <p className="font-semibold">
        {recalibration.anyActive
          ? `A local adjustment is active for: ${recalibration.active.map((a) => a.condition).join(", ")}.`
          : "No local recalibration is active: the models' own scores are being used."}
      </p>
    </div>
  );
}

function Header({ data }) {
  const clinic = data.scope === "clinic";
  const patients = data.patientCount == null ? "Fewer than 5 adult patients" : `${data.patientCount} adult patient${data.patientCount === 1 ? "" : "s"}`;
  return (
    <div className="space-y-1 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-extrabold text-slate-900">{clinic ? "Clinic overview" : "Your patients at a glance"}</h2>
      <p className="text-sm text-slate-600">
        {patients}
        {clinic ? " across the clinic" : " assigned to you"}, as of {data.asOf.slice(0, 10)}.
        {data.excludedUnderAge.suppressed ? " Some patients under 18 are left out." : data.excludedUnderAge.value > 0 ? ` ${data.excludedUnderAge.value} under 18 left out.` : ""}
      </p>
      {data.suppression.applied ? (
        <p className="text-xs font-semibold text-slate-600">
          This view shows aggregates only. Any group of fewer than {data.suppression.minimumGroup} patients is hidden, and so is a rate whose remainder would be that small, so no
          patient can be picked out. No names or identifiers are included.
        </p>
      ) : (
        <p className="text-xs text-slate-500">Aggregates over your own patients. No names are shown here; use the patient list to open a record.</p>
      )}
      {data.truncated ? (
        <p role="status" className="text-xs font-semibold text-amber-800">
          There are more patients than this view reads ({data.limit}); the figures cover the first {data.limit}.
        </p>
      ) : null}
    </div>
  );
}

/** The clinic overview for the signed-in user: a doctor's own patients, or the whole clinic with small groups hidden. */
export function ClinicOverview() {
  const { data, isLoading, error } = useClinicDashboard(true);
  if (error) return <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">{error}</p>;
  if (isLoading || !data) return <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" aria-label="Loading the overview" />;

  return (
    <div className="space-y-5">
      <Header data={data} />
      <Card title="Latest risk category">
        <RiskCategoryTable cells={data.riskCategories} />
      </Card>
      <Card title="Diabetes control">
        <p className="text-xs text-slate-500">
          Patients with a diabetes signal: {data.glycaemia.denominator ?? "hidden (a small group)"}. A patient with no HbA1c in the last 12 months is counted as having no recent result, never as controlled.
        </p>
        <RateList title="HbA1c" rates={[...data.glycaemia.below, data.glycaemia.noRecentHbA1c]} />
      </Card>
      <Card title="Blood pressure">
        <p className="text-xs text-slate-500">Patients with a reading in the last 12 months: {data.bloodPressure.denominator ?? "hidden (a small group)"}. One clinic reading, not a confirmed average.</p>
        <RateList title="Blood pressure control" rates={[...data.bloodPressure.controlled, data.bloodPressure.noRecentReading]} />
      </Card>
      <Card title="Lipid testing">
        <RateList title="Lipid profile in the last 12 months" rates={[data.lipids.diabetes, data.lipids.allPatients]} />
      </Card>
      <Card title="Open care gaps">
        <CareGapTable gaps={data.careGaps} />
      </Card>
      <Card title="Adverse trends">
        <RateList title="Patients whose results are heading the wrong way" rates={data.adverseTrends} />
      </Card>
      <Card title="Overdue follow-ups">
        <p className="text-sm text-slate-800">
          {count(data.overdueFollowUps.followUps)} open follow-up{data.overdueFollowUps.followUps.value === 1 ? "" : "s"} past due, for {count(data.overdueFollowUps.patients)} patient
          {data.overdueFollowUps.patients.value === 1 ? "" : "s"}.
        </p>
      </Card>
      <Card title="How well the models are doing here">
        <Performance data={data} />
      </Card>
      <section aria-label="Limits of these figures" className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <h3 className="text-sm font-bold text-slate-800">Limits of these figures</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
          {data.caveats.map((caveat) => (
            <li key={caveat}>{caveat}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
