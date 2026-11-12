import { ReviewBanner } from "../../decisionSupport/components/ReviewBanner";

const LEVEL_STYLE = {
  emergency: "border-red-300 bg-red-50 text-red-900",
  urgent: "border-amber-300 bg-amber-50 text-amber-900",
};
const LEVEL_LABEL = { emergency: "Emergency", urgent: "Urgent" };

export function InterviewSummary({ summary, onUse, onRestart }) {
  return (
    <div className="space-y-4">
      <ReviewBanner reviewStatus={summary.reviewStatus} />

      {summary.redFlags.length > 0 ? (
        <section aria-label="Red flags" className="space-y-2">
          {summary.redFlags.map((flag) => (
            <div key={flag.id} role={flag.level === "emergency" ? "alert" : "note"} className={`rounded-xl border px-4 py-3 text-sm ${LEVEL_STYLE[flag.level]}`}>
              <span className="font-bold">{LEVEL_LABEL[flag.level]}: </span>
              {flag.message}
            </div>
          ))}
        </section>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          No red flags were raised by these answers. That does not rule anything out: it only means none of the listed warning patterns matched.
        </p>
      )}

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Chief complaint</p>
          <p className="text-sm font-semibold text-slate-900">{summary.chiefComplaint}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Symptoms</p>
          {summary.symptoms.length ? (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {summary.symptoms.map((s) => (
                <span key={s} className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-blue-100">
                  {s}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">None recorded</p>
          )}
        </div>
        {summary.notes ? (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Notes</p>
            <p className="whitespace-pre-line text-sm text-slate-700">{summary.notes}</p>
          </div>
        ) : null}
        <p className="text-xs text-slate-500">
          {summary.answered} of {summary.totalQuestions} questions answered.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onUse} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">
          Use in the diagnosis form
        </button>
        <button type="button" onClick={onRestart} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
          Start another interview
        </button>
      </div>
    </div>
  );
}
