import { Bot, CheckCircle2, CircleAlert, Info, Sparkles } from "lucide-react";
import { ConfidenceMeter } from "./ClinicalBadges";
import { formatProbability } from "./constants";

const AGREEMENT_TONE = {
  agrees: { box: "border-emerald-200 bg-emerald-50 text-emerald-900", Icon: CheckCircle2, title: "The AI agrees with the model" },
  disagrees: { box: "border-amber-300 bg-amber-50 text-amber-900", Icon: CircleAlert, title: "The AI and the model disagree" },
  outside_model: { box: "border-sky-200 bg-sky-50 text-sky-900", Icon: Info, title: "The AI suggests a disease outside the model" },
  no_model: { box: "border-slate-200 bg-slate-50 text-slate-800", Icon: Info, title: "No model result to compare" },
};

// "claude-sonnet-5-5" -> "Claude Sonnet 5.5"
function modelName(model) {
  if (!model) return "AI";
  const words = model.split("-");
  const version = [];
  while (words.length && /^\d+$/.test(words[words.length - 1])) version.unshift(words.pop());
  const name = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return version.length ? `${name} ${version.join(".")}` : name;
}

function Result({ explanation }) {
  const tone = AGREEMENT_TONE[explanation.agreement?.status] || AGREEMENT_TONE.no_model;
  const { Icon } = tone;
  return (
    <div className="space-y-4">
      {explanation.agreement ? (
        <div role="status" className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${tone.box}`}>
          <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">{tone.title}</p>
            <p className="text-sm">{explanation.agreement.message}</p>
          </div>
        </div>
      ) : null}

      {explanation.explanation ? (
        <figure className="rounded-2xl border border-violet-200 bg-white px-5 py-4 shadow-sm">
          <figcaption className="flex items-center gap-1.5 text-sm font-semibold text-violet-800">
            <Bot size={15} aria-hidden="true" />
            {modelName(explanation.model)}: overall reasoning
          </figcaption>
          <p className="mt-1.5 text-[15px] leading-relaxed text-slate-700">{explanation.explanation}</p>
        </figure>
      ) : null}

      {explanation.differentials?.length ? (
        <div>
          <h4 className="mb-2 text-sm font-semibold text-slate-900">The AI&apos;s differential</h4>
          <ol className="space-y-2">
            {explanation.differentials.map((d) => (
              <li key={`${d.rank}-${d.diagnosis}`} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm font-bold text-slate-500">{d.rank}.</span>
                  <span className="text-[15px] font-semibold text-slate-900">{d.diagnosis}</span>
                  <ConfidenceMeter likelihood={d.likelihood} />
                  {typeof d.modelProbability === "number" ? (
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200">
                      Model: {formatProbability(d.modelProbability)}
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200">
                      Not covered by the model
                    </span>
                  )}
                </div>
                {d.likelihoodBasis ? <p className="mt-1 text-sm text-slate-500">{d.likelihoodBasis}</p> : null}
                {d.reasoning ? <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{d.reasoning}</p> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {explanation.urgentFlags?.length ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
          <p className="text-sm font-semibold text-rose-800">Red flags the AI points out</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-rose-900">
            {explanation.urgentFlags.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {explanation.treatmentGuidance?.firstLine || explanation.treatmentGuidance?.notes ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <p className="font-semibold text-slate-800">The AI&apos;s management suggestion</p>
          {explanation.treatmentGuidance.firstLine ? <p className="mt-1">{explanation.treatmentGuidance.firstLine}</p> : null}
          {explanation.treatmentGuidance.notes ? <p className="mt-1 text-slate-600">{explanation.treatmentGuidance.notes}</p> : null}
          <p className="mt-2 text-xs text-slate-500">Any prescription still goes through the medication safety check.</p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The optional AI explanation. Nothing is sent to the AI until the doctor presses the button; the AI's answer never
 * changes the statistical model's probabilities above.
 */
export function AiExplanationPanel({ status, explanation, isLoading, error, onRun }) {
  const unavailable = status?.checked && !status.available;
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-violet-200 bg-violet-50/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-3xl text-sm text-slate-700">
          Optional. Sends the de-identified case and the model&apos;s result to an AI for written reasoning and a second opinion.
          It never changes the model&apos;s percentages. Nothing is sent unless you press the button.
        </p>
        <button
          type="button"
          onClick={onRun}
          disabled={isLoading || unavailable || !status?.checked}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
        >
          <Sparkles size={16} aria-hidden="true" />
          {isLoading ? "Asking the AI…" : explanation ? "Ask the AI again" : "Add AI explanation"}
        </button>
      </div>
      {unavailable ? (
        <p className="text-sm text-slate-500">The AI explanation is not available{status.detail ? `: ${status.detail}` : ""}. The model&apos;s report above is complete without it.</p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          The AI explanation failed: {error.message || "request failed"}. The model&apos;s report above is unaffected.
        </p>
      ) : null}
      {isLoading ? <p className="text-sm text-slate-500" aria-busy="true">The AI is reading the case. This usually takes 20–40 seconds…</p> : null}
      {explanation && !isLoading ? <Result explanation={explanation} /> : null}
    </div>
  );
}
