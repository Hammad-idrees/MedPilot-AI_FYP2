import { useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { getTreatmentComparison } from "../services/decisionSupportService";
import { useRequest } from "../hooks/useRequest";
import { ReviewBanner } from "./ReviewBanner";
import { GOAL_STATUS, SAFETY_STATUS, baselineText, bySafety, changeText, eventText, measureLabels, projectedText } from "./comparisonFormat";

const pregnancyBody = (value) => (value === "yes" ? { isPregnant: true } : value === "no" ? { isPregnant: false } : {});
const formatDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Baseline({ data }) {
  if (!data.baseline) {
    return (
      <div role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <p className="font-bold">Not calculated: the starting value is missing, so no projection is shown.</p>
        <ul className="mt-1 list-disc pl-4">
          {data.missing.map((m) => (
            <li key={m.name}>
              {m.label}: <span>{m.where}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const { baseline } = data;
  return (
    <div className="text-sm text-slate-700">
      <p>
        Starting from: <strong>{baselineText(data.measure, baseline)}</strong> (recorded {formatDate(baseline.date)})
      </p>
      {baseline.stale ? (
        <p role="note" className="mt-1 rounded-lg bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800">
          {baseline.staleNote}
        </p>
      ) : null}
    </div>
  );
}

function Source({ estimate }) {
  const { source } = estimate;
  return (
    <details className="text-xs text-slate-600">
      <summary className="cursor-pointer font-semibold text-slate-700">Where this number comes from</summary>
      <div className="mt-1 space-y-1">
        <p>
          Measured on: {estimate.basis}.
        </p>
        <p>
          <a href={source.url} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 underline">
            {source.name}
          </a>
        </p>
        <p>Population: {source.population}</p>
        <p>Checked: {source.verification}</p>
        <ul className="list-disc pl-4">
          {estimate.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function Notes({ notes }) {
  return notes?.map((note) => (
    <p key={note} role="note" className="text-xs font-semibold text-amber-800">
      {note}
    </p>
  ));
}

// For a blocked regimen the numbers are kept for comparison, but no goal chip or benefit is shown: it must not look recommended.
function Numbers({ item, measure, labels }) {
  const goal = GOAL_STATUS[item.goal.status] ?? GOAL_STATUS.unknown;
  const blocked = item.safety?.status === "blocked";
  return (
    <>
      {blocked ? (
        <p role="note" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900">
          Blocked for this patient: the numbers below are shown for comparison only.
        </p>
      ) : null}
      <dl className="space-y-1 text-sm">
        <div>
          <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{labels.change}</dt>
          <dd className="text-slate-900">{changeText(measure, item.expectedChange)}</dd>
        </div>
        {item.projected ? (
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{labels.projected}</dt>
            <dd className="text-slate-900">{projectedText(measure, item.projected)}</dd>
          </div>
        ) : null}
        {item.eventReduction && !blocked ? (
          <div>
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{labels.benefit}</dt>
            <dd className="text-slate-900">{eventText(item.eventReduction)}</dd>
          </div>
        ) : null}
      </dl>
      {!blocked ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${goal.chip}`}>{goal.label}</span>
          <span>{item.goal.text}</span>
        </p>
      ) : null}
      <Notes notes={item.notes} />
      <Source estimate={item.estimate} />
    </>
  );
}

function RegimenCard({ item, measure }) {
  const safety = SAFETY_STATUS[item.safety?.status] ?? SAFETY_STATUS.unchecked;
  const blocked = item.safety?.status === "blocked";
  return (
    <article aria-label={item.label} className={`space-y-2 rounded-2xl border bg-white p-4 shadow-sm ${blocked ? "border-rose-300" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h5 className="text-sm font-extrabold text-slate-900">{item.label}</h5>
          <p className="text-xs text-slate-600">{item.drugs.join(" + ")}</p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${safety.chip}`}>{safety.label}</span>
      </div>
      {item.safety?.flags?.length ? (
        <ul className="list-disc pl-4 text-xs text-rose-800">
          {item.safety.flags.map((flag, i) => (
            <li key={`${i}-${flag.message}`}>{flag.message}</li>
          ))}
        </ul>
      ) : null}
      {item.estimate ? (
        <Numbers item={item} measure={measure} labels={measureLabels(measure)} />
      ) : (
        <p role="note" className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span className="font-bold">No verified estimate.</span> {item.unknownReason}
        </p>
      )}
    </article>
  );
}

function Result({ data }) {
  if (!data.matched) {
    return (
      <div className="space-y-3">
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900">
          {data.message}
        </div>
        <ReviewBanner reviewStatus={data.reviewStatus} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <ReviewBanner reviewStatus={data.reviewStatus} />
      <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        {data.disclaimer}
      </p>
      {data.notes?.map((note) => (
        <p key={note} role="note" className="text-xs font-semibold text-amber-800">
          {note}
        </p>
      ))}
      {data.assumptions?.length ? (
        <ul role="note" className="list-disc rounded-xl bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-700">
          {data.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-slate-600">{data.goal.text}</p>
      <Baseline data={data} />
      <div className="grid gap-4 md:grid-cols-2">
        {bySafety(data.items).map((item) => (
          <RegimenCard key={item.regimenId} item={item} measure={data.measure} />
        ))}
      </div>
    </div>
  );
}

/**
 * Side-by-side average effect of each regimen of one guideline, from published trials. Collapsed until asked for and read-only (no AI call, nothing
 * saved); it is read again each time it is opened so the safety verdicts and starting value are current.
 */
export function TreatmentComparison({ patientId, conditionId, pregnancy = "unknown" }) {
  const [open, setOpen] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  const panelId = `comparison-${conditionId}`;
  const body = { conditionId, ...pregnancyBody(pregnancy) };
  const key = open && patientId ? `${patientId}|${JSON.stringify(body)}|${openCount}` : null;
  const { data, error, isLoading } = useRequest(key, (token) => getTreatmentComparison(token, patientId, body));

  const toggle = () => {
    if (!open) setOpenCount((n) => n + 1);
    setOpen((v) => !v);
  };

  return (
    <section aria-label="Compare regimens">
      <Button variant="secondary" onClick={toggle} aria-expanded={open} aria-controls={panelId}>
        {open ? "Hide comparison" : "Compare expected effect of each regimen"}
      </Button>
      {open ? (
        <div id={panelId} className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
          {isLoading ? (
            <p role="status" className="text-sm text-slate-500">
              Reading this patient&apos;s record and the published effect sizes...
            </p>
          ) : null}
          {error ? (
            <div role="alert">
              <Alert tone="error" title="Could not compare the regimens">
                {error.message || "Request failed"}
              </Alert>
            </div>
          ) : null}
          {data ? <Result data={data} /> : null}
        </div>
      ) : null}
    </section>
  );
}
