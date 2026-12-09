import { useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, Ban, CheckCircle2, CircleHelp, CircleSlash, Clock, FlaskConical, HeartPulse, Info, MinusCircle, TestTube,
} from "lucide-react";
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
const effectLabel = (e) => `${e.label.split(" (")[0].split(" /")[0]} x${e.factor}`;

// Why a result was not used, grouped so the doctor can see at a glance what to do about it.
function reasonKind(reason = "") {
  if (/older than|too old/i.test(reason)) return { icon: Clock, tone: "text-amber-700", hint: "Repeat the test if it matters now." };
  if (/no rule/i.test(reason)) return { icon: CircleSlash, tone: "text-slate-500", hint: null };
  return { icon: Info, tone: "text-slate-500", hint: null };
}

function KindIcon({ item }) {
  const vital = item.kind === "vital";
  const Icon = vital ? HeartPulse : TestTube;
  return (
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${vital ? "bg-indigo-50 text-indigo-600" : "bg-sky-50 text-sky-600"}`} title={vital ? "Vital sign" : "Lab result"}>
      <Icon size={14} aria-hidden="true" />
    </span>
  );
}

function EvidenceTable({ evidence, labReportsAttached, labResultsSent }) {
  const used = evidence?.used || [];
  const notUsed = evidence?.notUsed || [];
  const total = used.length + notUsed.length;
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <FlaskConical size={18} className="text-blue-600" aria-hidden="true" />
            Lab results and vital signs
          </h4>
          <p className="mt-0.5 max-w-3xl text-xs text-slate-500">
            {labReportsAttached
              ? `All ${labResultsSent} result${labResultsSent === 1 ? "" : "s"} from the ${labReportsAttached} selected report${labReportsAttached === 1 ? "" : "s"} were given to the model. Each is listed below: used ones with how they changed the odds, the others with the reason.`
              : "No lab report was selected, so only the vital signs could be used. Select reports in the case details to include their results."}
          </p>
        </div>
        {total ? (
          <div className="flex shrink-0 gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-inset ring-emerald-200">
              <CheckCircle2 size={13} aria-hidden="true" /> {used.length} used
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-slate-600 ring-1 ring-inset ring-slate-200">
              <MinusCircle size={13} aria-hidden="true" /> {notUsed.length} not used
            </span>
          </div>
        ) : null}
      </div>

      {total ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-136 text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="py-2 pl-5 pr-3 font-semibold">Test</th>
                <th scope="col" className="py-2 pr-3 font-semibold">Value</th>
                <th scope="col" className="py-2 pr-5 font-semibold">What the model did with it</th>
              </tr>
            </thead>
            {used.length ? (
              <tbody>
                <tr>
                  <th colSpan={3} scope="colgroup" className="border-t border-slate-100 bg-emerald-50/40 py-1.5 pl-5 text-left text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                    Used by the model
                  </th>
                </tr>
                {used.map((u, i) => (
                  <tr key={`u-${u.code}-${i}`} className="border-t border-slate-100 align-top">
                    <td className="border-l-4 border-emerald-400 py-2.5 pl-4 pr-3">
                      <span className="flex items-center gap-2.5">
                        <KindIcon item={u} />
                        <span className="font-semibold text-slate-900">{u.name}</span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-semibold tabular-nums text-slate-900">{valueText(u)}</td>
                    <td className="py-2.5 pr-5">
                      <span className="block text-slate-700">{u.finding}</span>
                      {u.effects?.length ? (
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                          {u.effects.map((e) => {
                            const up = e.factor >= 1;
                            const Icon = up ? ArrowUpRight : ArrowDownRight;
                            return (
                              <span
                                key={e.disease}
                                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                                  up ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                }`}
                                title={up ? "Makes this disease more likely" : "Makes this disease less likely"}
                              >
                                <Icon size={12} aria-hidden="true" />
                                <span>{effectLabel(e)}</span>
                              </span>
                            );
                          })}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            ) : null}
            {notUsed.length ? (
              <tbody>
                <tr>
                  <th colSpan={3} scope="colgroup" className="border-t border-slate-100 bg-slate-50 py-1.5 pl-5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Not used, and why
                  </th>
                </tr>
                {notUsed.map((n, i) => {
                  const k = reasonKind(n.reason);
                  return (
                    <tr key={`n-${n.code}-${i}`} className="border-t border-slate-100 align-top">
                      <td className="border-l-4 border-slate-200 py-2.5 pl-4 pr-3">
                        <span className="flex items-center gap-2.5">
                          <KindIcon item={n} />
                          <span className="font-medium text-slate-700">{n.name}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-slate-600">{valueText(n)}</td>
                      <td className="py-2.5 pr-5">
                        <span className={`flex items-start gap-1.5 text-xs ${k.tone}`}>
                          <k.icon size={13} className="mt-px shrink-0" aria-hidden="true" />
                          <span>{n.reason}</span>
                        </span>
                        {k.hint ? <span className="mt-0.5 block pl-5 text-[11px] text-slate-400">{k.hint}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ) : null}
          </table>
        </div>
      ) : (
        <p className="mx-5 mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">No lab results or vital signs were available.</p>
      )}
      <p className="flex items-start gap-1.5 border-t border-slate-100 bg-slate-50/60 px-5 py-2.5 text-[11px] text-slate-500">
        <Info size={12} className="mt-px shrink-0" aria-hidden="true" />
        <span>
          &quot;x4&quot; means the finding multiplies the odds of that disease by 4 (red: more likely, green: less likely). Results without a rule still appear in the Lab interpretation section. These likelihood ratios are approximate and not yet clinically reviewed.
        </span>
      </p>
    </div>
  );
}

export function StatisticalModelSection({ model }) {
  if (!model?.available) return null;
  return (
    <div className="space-y-4">
      <ProbabilityBars probabilities={model.probabilities} threshold={model.abstentionThreshold} abstained={model.abstained} />
      <SymptomsRead symptoms={model.symptoms} />
      <EvidenceTable evidence={model.evidence} labReportsAttached={model.labReportsAttached} labResultsSent={model.labResultsSent} />
    </div>
  );
}
