import { CheckCircle2, CircleHelp, FlaskConical, ShieldAlert, Users, X } from "lucide-react";
import { formatProbability } from "./constants";
import { OutbreakContext } from "./OutbreakRadar";

// Diagnosis 2.0: how sure the model is (the 90% answer set), the question that would narrow it most, the serious
// diseases that must not be missed, and whether the ensemble's models agree. All from the statistical model; no AI.

const URGENCY_TONE = {
  emergency: "bg-rose-100 text-rose-800 ring-rose-200",
  urgent: "bg-amber-100 text-amber-800 ring-amber-200",
  routine: "bg-slate-100 text-slate-700 ring-slate-200",
};

function AnswerSet({ answerSet }) {
  if (!answerSet?.diseases?.length) return null;
  const single = answerSet.diseases.length === 1;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h4 className="text-base font-semibold text-slate-900">90% answer set</h4>
      <p className="mt-0.5 text-xs text-slate-500">
        {single
          ? "One disease: in testing, a single-disease set held the true diagnosis about 9 times in 10 or more."
          : `${answerSet.diseases.length} diseases that together hold the true diagnosis 9 times in 10. Fewer diseases means a surer model.`}
      </p>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label="Answer set">
        {answerSet.diseases.map((d) => (
          <li key={d.id} className="rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800 ring-1 ring-inset ring-blue-200">
            {d.label} <span className="tabular-nums text-blue-600">{formatProbability(d.probability)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NextQuestion({ question, answers, onAnswer, onClearAnswers, busy }) {
  const given = Object.entries(answers || {});
  if (!question && !given.length) return null;
  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 shadow-sm">
      <h4 className="flex items-center gap-1.5 text-base font-semibold text-indigo-900">
        <CircleHelp size={17} aria-hidden="true" />
        Ask next
      </h4>
      {question ? (
        <>
          <p className="mt-1 text-[15px] text-slate-800">{question.text}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            The question that would narrow the diagnosis most (expected information gain {question.expectedGain} bits). The answer re-runs the model.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onAnswer(question.symptom, true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <CheckCircle2 size={15} aria-hidden="true" /> Yes
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onAnswer(question.symptom, false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              <X size={15} aria-hidden="true" /> No
            </button>
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-700">No further question would change the diagnosis much.</p>
      )}
      {given.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-indigo-100 pt-3 text-xs text-slate-600">
          <span>Answers so far:</span>
          {given.map(([id, yes]) => (
            <span key={id} className={`rounded-full px-2 py-0.5 ring-1 ring-inset ${yes ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-slate-100 text-slate-700 ring-slate-200"}`}>
              {id.replace(/_/g, " ")}: {yes ? "yes" : "no"}
            </span>
          ))}
          <button type="button" disabled={busy} onClick={onClearAnswers} className="font-semibold text-indigo-700 hover:underline disabled:text-slate-400">
            Clear answers
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DontMissList({ items, title = "Don't miss", note, outbreak }) {
  if (!items?.length) return null;
  const active = Object.fromEntries((outbreak?.applied || []).map((a) => [a.disease, a]));
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5 shadow-sm">
      <h4 className="flex items-center gap-1.5 text-base font-semibold text-rose-900">
        <ShieldAlert size={17} aria-hidden="true" />
        {title}
      </h4>
      <p className="mt-0.5 text-xs text-slate-600">
        {note || "Serious diseases that fit the findings and should be ruled out, worked out from the model's symptom data."}
      </p>
      <ul className="mt-3 space-y-2">
        {items.map((d) => (
          <li key={d.id} className="rounded-xl border border-rose-100 bg-white px-4 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">{d.label}</span>
              {d.urgency ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${URGENCY_TONE[d.urgency] || URGENCY_TONE.routine}`}>{d.urgency}</span> : null}
              {typeof d.probability === "number" ? <span className="text-xs tabular-nums text-slate-500">model {formatProbability(d.probability)}</span> : null}
              {d.source === "llm" ? <span className="text-xs text-violet-700">from the evidence review</span> : null}
              {active[d.id] ? (
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-inset ring-sky-200">
                  active outbreak{outbreak?.city ? ` in ${outbreak.city}` : ""}
                </span>
              ) : null}
            </div>
            {d.fits?.length ? <p className="mt-1 text-slate-600">Fits: {d.fits.join(", ")}</p> : null}
            {d.askAbout ? <p className="mt-0.5 text-slate-600">To rule it in or out, ask about: <span className="font-medium">{d.askAbout.label.toLowerCase()}</span></p> : null}
            {d.reason ? (
              <p className="mt-0.5 text-slate-700">
                {d.reason} {d.citations?.length ? <span className="text-xs text-violet-700">{d.citations.map((n) => `[${n}]`).join("")}</span> : null}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Agreement({ agreement, modelOutputs, research }) {
  if (typeof agreement !== "number" || !modelOutputs?.length) return null;
  const agreeing = Math.round(agreement * modelOutputs.length);
  const all = agreeing === modelOutputs.length;
  // the 98.7% figure was measured for the standard three-model ensemble, not for the research ensemble with TabPFN
  const allNote = research?.tabpfn ? "" : " When all agree, the top diagnosis was right 98.7% of the time in testing.";
  return (
    <p className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm ${all ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      <Users size={16} aria-hidden="true" />
      {agreeing} of {modelOutputs.length} models in the ensemble put the same disease first.
      {all ? allNote : " Disagreement means a harder case: check the answer set."}
    </p>
  );
}

function ResearchMode({ research }) {
  if (!research) return null;
  return research.tabpfn ? (
    <p className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-sm text-violet-900">
      <FlaskConical size={16} aria-hidden="true" />
      <span className="font-semibold">Research mode:</span> TabPFN-3 (a pretrained neural network for tables) joined XGBoost and logistic
      regression; the answer set was recalibrated for this ensemble.
      <span className="text-xs opacity-80">TabPFN-3 licence: non-commercial research only.</span>
    </p>
  ) : (
    <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700">
      <FlaskConical size={16} aria-hidden="true" />
      Research mode is on, but TabPFN did not take part in this result. {research.note}
    </p>
  );
}

/** Shown for Diagnosis 2.0 results only. `onAnswer(symptomId, yes)` re-runs the diagnosis with the answer added. */
export function NarrowingSection({ model, answers, onAnswer, onClearAnswers, busy }) {
  if (!model || model.engine !== "v2") return null;
  return (
    <div className="space-y-4">
      <ResearchMode research={model.researchMode} />
      <Agreement agreement={model.agreement} modelOutputs={model.modelOutputs} research={model.researchMode} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AnswerSet answerSet={model.answerSet} />
        <NextQuestion question={model.nextQuestion} answers={answers} onAnswer={onAnswer} onClearAnswers={onClearAnswers} busy={busy} />
      </div>
      <OutbreakContext outbreak={model.outbreak} top={model.outbreak?.top} />
      <DontMissList items={model.dontMiss} outbreak={model.outbreak} />
    </div>
  );
}
