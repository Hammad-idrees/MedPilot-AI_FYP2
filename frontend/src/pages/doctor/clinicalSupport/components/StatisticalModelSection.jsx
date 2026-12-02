import { useState } from "react";
import { Activity, Ban, CircleHelp, FlaskConical, HeartPulse } from "lucide-react";
import { formatProbability } from "./constants";

const TOP = 3;

// The statistical model's own view of the case: every disease's probability, the symptoms it read, and every lab
// result and vital sign it was given, used or not. Nothing here comes from the AI.

function ProbabilityBars({ probabilities = [], threshold, abstained }) {
  const [showAll, setShowAll] = useState(false);
  if (!probabilities.length) return null;
  const shown = showAll ? probabilities : probabilities.slice(0, TOP);
  const rest = probabilities.slice(TOP);
  const restTotal = rest.reduce((sum, p) => sum + p.probability, 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h4 className="text-base font-semibold text-slate-900">Most likely diseases</h4>
      <p className="mt-0.5 text-xs text-slate-500">
        The three most likely of the {probabilities.length} diseases the model covers.
        {typeof threshold === "number" ? ` Below ${formatProbability(threshold)} for the top disease the case is reported as uncertain.` : ""}
      </p>
      <ul className="mt-4 space-y-2.5" aria-label="Most likely diseases">
        {shown.map((p, i) => (
          <li key={p.disease} className="grid grid-cols-[minmax(0,12rem)_1fr_4rem] items-center gap-3 text-sm">
            <span className={`truncate ${i === 0 ? "font-semibold text-slate-900" : "text-slate-700"}`} title={p.label}>
              {p.label}
            </span>
            <span className="relative block h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
              <span
                className={`block h-full rounded-full ${i === 0 ? (abstained ? "bg-amber-400" : "bg-blue-600") : "bg-slate-400"}`}
                style={{ width: `${Math.max(1, Math.round(p.probability * 100))}%` }}
              />
              {typeof threshold === "number" ? (
                <span className="absolute inset-y-0 w-px bg-slate-500/60" style={{ left: `${Math.round(threshold * 100)}%` }} />
              ) : null}
            </span>
            <span className="text-right font-semibold tabular-nums text-slate-800">{formatProbability(p.probability)}</span>
          </li>
        ))}
      </ul>
      {rest.length ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          {showAll ? (
            <span>All {probabilities.length} diseases; the probabilities add up to 100% because the model assumes the patient has one of them.</span>
          ) : (
            <span>
              The other {rest.length} diseases together: {formatProbability(restTotal)}
            </span>
          )}
          <button type="button" onClick={() => setShowAll((v) => !v)} className="font-semibold text-blue-700 hover:underline">
            {showAll ? "Show top 3 only" : `Show all ${probabilities.length}`}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Chip({ tone, children, title }) {
  const tones = {
    used: "bg-blue-50 text-blue-800 ring-blue-200",
    vital: "bg-indigo-50 text-indigo-800 ring-indigo-200",
    negated: "bg-slate-100 text-slate-600 ring-slate-200",
    unknown: "bg-amber-50 text-amber-900 ring-amber-200",
  };
  return (
    <li title={title} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}>
      {children}
    </li>
  );
}

function SymptomsRead({ symptoms }) {
  if (!symptoms) return null;
  const fromVitals = new Set((symptoms.fromVitals || []).map((s) => s.id));
  const used = (symptoms.used || []).filter((s) => !fromVitals.has(s.id));
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h4 className="flex items-center gap-2 text-base font-semibold text-slate-900">
        <Activity size={18} className="text-blue-600" aria-hidden="true" />
        What the model understood
      </h4>
      <p className="mt-0.5 text-xs text-slate-500">Your complaint and symptoms matched to the model&apos;s symptom list (English and Roman Urdu).</p>
      <div className="mt-3 space-y-3">
        {used.length ? (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-600">Used</p>
            <ul className="flex flex-wrap gap-1.5">
              {used.map((s) => (
                <Chip key={s.id} tone="used">
                  {s.label}
                </Chip>
              ))}
            </ul>
          </div>
        ) : null}
        {symptoms.fromVitals?.length ? (
          <div>
            <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-600">
              <HeartPulse size={13} aria-hidden="true" />
              From the vital signs
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {symptoms.fromVitals.map((s) => (
                <Chip key={s.id} tone="vital" title={s.from}>
                  {s.label} ({s.from})
                </Chip>
              ))}
            </ul>
          </div>
        ) : null}
        {symptoms.negated?.length ? (
          <div>
            <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Ban size={13} aria-hidden="true" />
              Stated as absent (not counted)
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {symptoms.negated.map((s) => (
                <Chip key={s.id} tone="negated">
                  No {s.label.toLowerCase()}
                </Chip>
              ))}
            </ul>
          </div>
        ) : null}
        {symptoms.unrecognised?.length ? (
          <div>
            <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-amber-800">
              <CircleHelp size={13} aria-hidden="true" />
              Not recognised (not used): rephrase in plain words if it matters
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {symptoms.unrecognised.map((s, i) => (
                <Chip key={`${s}-${i}`} tone="unknown">
                  {s}
                </Chip>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const valueText = (item) => [item.value, item.unit].filter((v) => v !== null && v !== undefined && v !== "").join(" ");

function effectText(effects = []) {
  return effects.map((e) => `${e.label.split(" (")[0].split(" /")[0]} x${e.factor}`).join(", ");
}

function EvidenceTable({ evidence, labReportsAttached, labResultsSent }) {
  const used = evidence?.used || [];
  const notUsed = evidence?.notUsed || [];
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h4 className="flex items-center gap-2 text-base font-semibold text-slate-900">
        <FlaskConical size={18} className="text-blue-600" aria-hidden="true" />
        Lab results and vital signs
      </h4>
      <p className="mt-0.5 text-xs text-slate-500">
        {labReportsAttached
          ? `All ${labResultsSent} result${labResultsSent === 1 ? "" : "s"} from the ${labReportsAttached} selected report${labReportsAttached === 1 ? "" : "s"} were given to the model. Each is listed below: used ones with how they changed the odds, the others with the reason.`
          : "No lab report was selected, so only the vital signs could be used. Select reports in the case details to include their results."}
      </p>
      {used.length || notUsed.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-136 text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="py-2 pr-3 font-semibold">Test</th>
                <th scope="col" className="py-2 pr-3 font-semibold">Value</th>
                <th scope="col" className="py-2 pr-3 font-semibold">Used?</th>
                <th scope="col" className="py-2 font-semibold">Effect or reason</th>
              </tr>
            </thead>
            <tbody>
              {used.map((u, i) => (
                <tr key={`u-${u.code}-${i}`} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 font-medium text-slate-800">{u.name}</td>
                  <td className="py-2 pr-3 tabular-nums text-slate-700">{valueText(u)}</td>
                  <td className="py-2 pr-3">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">Used</span>
                  </td>
                  <td className="py-2 text-slate-700">
                    <span className="block">{u.finding}</span>
                    <span className="block text-xs text-slate-500">{effectText(u.effects)}</span>
                  </td>
                </tr>
              ))}
              {notUsed.map((n, i) => (
                <tr key={`n-${n.code}-${i}`} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 text-slate-700">{n.name}</td>
                  <td className="py-2 pr-3 tabular-nums text-slate-600">{valueText(n)}</td>
                  <td className="py-2 pr-3">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">Not used</span>
                  </td>
                  <td className="py-2 text-xs text-slate-500">{n.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">No lab results or vital signs were available.</p>
      )}
      <p className="mt-3 text-[11px] text-slate-400">
        &quot;x4&quot; means the finding multiplies the odds of that disease by 4. These likelihood ratios are approximate and not yet clinically reviewed.
      </p>
    </div>
  );
}

export function StatisticalModelSection({ model }) {
  if (!model?.available) return null;
  return (
    <div className="space-y-4">
      <ProbabilityBars probabilities={model.probabilities} threshold={model.abstentionThreshold} abstained={model.abstained} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SymptomsRead symptoms={model.symptoms} />
        <EvidenceTable evidence={model.evidence} labReportsAttached={model.labReportsAttached} labResultsSent={model.labResultsSent} />
      </div>
    </div>
  );
}
