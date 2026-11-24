import { useState } from "react";
import { Link } from "react-router-dom";
import { useNextTests } from "../../../../features/predictive/hooks/usePredictive";
import { formatDate, percent } from "./riskFormat";

// Every priority has a word and a mark as well as a colour.
const PRIORITY_META = {
  unblocks: { text: "Unlocks a result", mark: "◆", pill: "bg-blue-100 text-blue-800 ring-blue-200" },
  could_change: { text: "Could change the category", mark: "▲", pill: "bg-amber-100 text-amber-800 ring-amber-200" },
  overdue: { text: "Overdue check", mark: "!", pill: "bg-red-100 text-red-700 ring-red-200" },
  stale: { text: "Old result", mark: "◔", pill: "bg-slate-100 text-slate-700 ring-slate-200" },
  minor: { text: "Small effect", mark: "·", pill: "bg-slate-100 text-slate-600 ring-slate-200" },
};

const score = (p) => (p == null ? "not scored" : percent(p));
const BAND = { high: "high", medium: "medium", low: "low", unknown: "not known" };

function PriorityPill({ priority }) {
  const meta = PRIORITY_META[priority] ?? PRIORITY_META.minor;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ${meta.pill}`}>
      <span aria-hidden="true">{meta.mark}</span>
      {meta.text}
    </span>
  );
}

function focusSection(id) {
  const element = document.getElementById(id);
  element?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  element?.focus?.();
}

// Where to add the value. The risk profile editor is on this page; labs and vitals are entered on the patient profile page.
function WhereToAdd({ item }) {
  return (
    <p className="text-xs text-slate-700">
      <span className="font-bold">Where to add it:</span> {item.where}.{" "}
      {item.target === "profile" ? (
        <button type="button" onClick={() => focusSection("risk-profile")} className="font-semibold text-blue-700 underline-offset-2 hover:underline">
          Go to the risk profile
        </button>
      ) : (
        <Link to="/doctor/patient-profile" className="font-semibold text-blue-700 underline-offset-2 hover:underline">
          Open the patient profile
        </Link>
      )}
    </p>
  );
}

function ScoreRange({ item }) {
  const range = item.expectedRange;
  if (!range) return null;
  return (
    <table className="w-full text-left text-[11px] text-slate-700">
      <caption className="pb-1 text-left font-semibold text-slate-600">
        Score re-run with {item.label.toLowerCase()} at {range.input.low} and at {range.input.high} {range.input.unit} ({range.basis})
      </caption>
      <thead>
        <tr className="text-slate-500">
          <th scope="col" className="pr-3 font-bold">Condition</th>
          <th scope="col" className="pr-3 font-bold">Now</th>
          <th scope="col" className="pr-3 font-bold">At {range.input.low}</th>
          <th scope="col" className="pr-3 font-bold">At {range.input.high}</th>
          <th scope="col" className="font-bold">Category</th>
        </tr>
      </thead>
      <tbody>
        {range.scores.map((s) => (
          <tr key={s.condition}>
            <th scope="row" className="pr-3 font-semibold">{s.label}</th>
            <td className="pr-3">{score(s.baselineProbability)} ({BAND[s.baselineCategory]})</td>
            <td className="pr-3">{score(s.lowProbability)} ({BAND[s.lowCategory]})</td>
            <td className="pr-3">{score(s.highProbability)} ({BAND[s.highCategory]})</td>
            <td className="font-semibold">{s.couldChangeCategory ? "could change" : "unchanged within this range"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ItemRow({ item }) {
  return (
    <li className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">
          <span className="mr-1.5 text-slate-500">{item.rank}.</span>
          {item.label}
        </h4>
        <PriorityPill priority={item.priority} />
      </div>
      <p className="text-xs text-slate-700">{item.why}</p>
      <ScoreRange item={item} />
      {item.lastMeasured ? <p className="text-[11px] text-slate-500">Last recorded {formatDate(item.lastMeasured)}</p> : null}
      <WhereToAdd item={item} />
    </li>
  );
}

function Notices({ data }) {
  return (
    <div className="space-y-2">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{data.disclaimer}</p>
      {!data.engineAvailable ? (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          The model service did not answer ({data.engineReason}), so the effect on each score could not be tested. The list comes from the record alone.
        </p>
      ) : null}
      {data.engineAvailable && data.notTested > 0 ? (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {data.notTested} more missing input{data.notTested === 1 ? " was" : "s were"} not re-scored, because each request is limited to {data.engineCallLimit} calls to the model service.
        </p>
      ) : null}
      {data.scenariosFailed > 0 ? (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {data.scenariosFailed} input{data.scenariosFailed === 1 ? "" : "s"} could not be re-scored because the model service failed part way.
        </p>
      ) : null}
    </div>
  );
}

function Body({ nextTests }) {
  const { data, isLoading, error } = nextTests;
  if (error) return <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>;
  if (isLoading || !data) return <p className="text-sm text-slate-500">Re-scoring the model with different values…</p>;
  return (
    <div className="space-y-3">
      <Notices data={data} />
      {data.items.length === 0 ? (
        <p className="text-sm font-semibold text-slate-700">Nothing missing or overdue was found for the inputs these models and scores use. That does not mean nothing else is worth checking.</p>
      ) : (
        <ol className="space-y-2" aria-label="Missing or old data, most useful first">
          {data.items.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </ol>
      )}
    </div>
  );
}

// "What would sharpen this?" Collapsed by default: opening it asks the model service to re-score the patient several times.
export function NextTestsPanel({ patientId }) {
  const [open, setOpen] = useState(false);
  const nextTests = useNextTests(patientId, open);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="What would sharpen this?">
      <h3 className="text-sm font-bold text-slate-800">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left">
          <span>What would sharpen this?</span>
          <span aria-hidden="true" className="text-slate-400">{open ? "Hide" : "Show"}</span>
        </button>
      </h3>
      {open && (
        <div className="space-y-3 border-t border-slate-100 p-5">
          <p className="text-xs text-slate-500">
            Missing or old results that block a score or leave it estimated, ranked by how much they could change what you see. It reads the record and re-runs the model;
            nothing is saved.
          </p>
          <Body nextTests={nextTests} />
        </div>
      )}
    </section>
  );
}
