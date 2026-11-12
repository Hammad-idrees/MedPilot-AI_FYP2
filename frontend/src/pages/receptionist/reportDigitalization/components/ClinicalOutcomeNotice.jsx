import { describeClinicalOutcome } from "../../../../features/labReports/utils/clinicalOutcome";

const TONES = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warn: "border-amber-300 bg-amber-50 text-amber-900",
  info: "border-slate-200 bg-slate-50 text-slate-700",
};

export function ClinicalOutcomeNotice({ clinical }) {
  const outcome = describeClinicalOutcome(clinical);
  if (!outcome) return null;

  return (
    <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${TONES[outcome.tone]}`}>
      <p className="font-semibold">{outcome.headline}</p>
      {outcome.notes.map((note) => (
        <p key={note} className="mt-1">
          {note}
        </p>
      ))}
      {outcome.skipped.length > 0 && (
        <div className="mt-2">
          <p className="font-semibold">Kept on the scanned report only:</p>
          <ul className="mt-1 list-disc pl-5">
            {outcome.skipped.map((row) => (
              <li key={`${row.testName}-${row.reason}`}>
                {row.testName}: {row.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
