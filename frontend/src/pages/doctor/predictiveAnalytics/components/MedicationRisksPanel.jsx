import { Panel } from "./riskUi";
import { formatDate } from "./riskFormat";

// Severity is a word and a mark as well as a colour.
const SEVERITY_META = {
  critical: { text: "Review now", mark: "!!", pill: "bg-red-100 text-red-700 ring-red-200" },
  warning: { text: "Review", mark: "!", pill: "bg-amber-100 text-amber-800 ring-amber-200" },
  info: { text: "Worth a look", mark: "i", pill: "bg-blue-100 text-blue-800 ring-blue-200" },
};

const SIGNAL_LABEL = {
  renal_threshold_crossed: "Kidney function",
  renal_threshold_approaching: "Kidney function trend",
  potassium_high: "Potassium",
  bp_uncontrolled_on_treatment: "Blood pressure",
  hba1c_above_goal: "HbA1c",
  renal_threshold: "Kidney function",
};

function SeverityPill({ severity }) {
  const meta = SEVERITY_META[severity] ?? SEVERITY_META.info;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ${meta.pill}`}>
      <span aria-hidden="true">{meta.mark}</span>
      {meta.text}
    </span>
  );
}

function FlagRow({ flag }) {
  return (
    <li className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">
          {flag.drug} <span className="font-medium text-slate-500">· {SIGNAL_LABEL[flag.signal] ?? flag.signal}</span>
        </h4>
        <SeverityPill severity={flag.severity} />
      </div>
      <p className="text-xs text-slate-800">{flag.message}</p>
      <table className="w-full text-left text-[11px] text-slate-700">
        <caption className="sr-only">{`Evidence for ${flag.drug}`}</caption>
        <thead>
          <tr className="text-slate-500">
            <th scope="col" className="pr-3 font-bold">Measure</th>
            <th scope="col" className="pr-3 font-bold">Value</th>
            <th scope="col" className="font-bold">Date</th>
          </tr>
        </thead>
        <tbody>
          {flag.evidence.map((e, i) => (
            <tr key={`${e.measure}-${i}`}>
              <th scope="row" className="pr-3 font-semibold">{e.measure}</th>
              <td className="pr-3">{e.value} {e.unit}</td>
              <td>{formatDate(e.date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500">Prescribed {formatDate(flag.prescribedOn)}. Source: {flag.source}.</p>
    </li>
  );
}

function NotChecked({ items }) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-sm font-bold text-amber-900">Not checked ({items.length})</p>
      <p className="mt-0.5 text-xs text-amber-900">These prescribed medicines are not in the drug database, so no review could be made for them. That is not a finding that they are safe.</p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-900" aria-label="Medicines not checked">
        {items.map((item) => (
          <li key={`${item.drug}-${item.prescribedOn}`}>
            <span className="font-semibold">{item.drug}</span>, prescribed {formatDate(item.prescribedOn)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Reviewed({ reviewed }) {
  const quiet = reviewed.filter((r) => !r.flagged && r.recognised);
  if (quiet.length === 0) return null;
  return (
    <details className="text-xs text-slate-700">
      <summary className="cursor-pointer font-semibold text-blue-700">{quiet.length} recognised, no flag</summary>
      <p className="mt-1 text-slate-600">No flag means no rule found a signal in the record. It does not mean the medicine is safe.</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {quiet.map((r) => (
          <li key={`${r.drug}-${r.prescribedOn}`}>
            {r.drug}, prescribed {formatDate(r.prescribedOn)}
            {r.signalsConsidered.length === 0 ? " (no linked review applies to this medicine)" : ""}
          </li>
        ))}
      </ul>
    </details>
  );
}

function NotEvaluated({ items }) {
  if (items.length === 0) return null;
  return (
    <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-700" aria-label="Signals that could not be evaluated">
      {items.map((s) => (
        <li key={s.signal}>
          <span className="font-semibold">{SIGNAL_LABEL[s.signal] ?? s.signal}:</span> {s.reason}
        </li>
      ))}
    </ul>
  );
}

function ReadNotices({ data }) {
  const unreadable = data.unreadable ?? { prescriptions: 0, entries: 0 };
  return (
    <>
      {unreadable.prescriptions > 0 ? (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {unreadable.entries} medicine entr{unreadable.entries === 1 ? "y" : "ies"} in {unreadable.prescriptions} saved prescription{unreadable.prescriptions === 1 ? "" : "s"} could not be read, so
          {unreadable.prescriptions === 1 ? " it is" : " they are"} not part of this review. Check the prescription record.
        </p>
      ) : null}
      {data.prescriptionsTruncated ? (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          More than {data.maxPrescriptions} prescriptions were saved in this period; only the newest {data.maxPrescriptions} were read.
        </p>
      ) : null}
    </>
  );
}

export function MedicationRisksPanel({ medicationRisks }) {
  const { data, isLoading, error } = medicationRisks;
  if (isLoading && !data) return <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  if (error) return <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">{error}</p>;
  if (!data) return null;

  const empty = data.reviewed.length === 0 && !(data.unreadable?.prescriptions > 0);
  return (
    <Panel title="Medication review flags">
      <p className="mb-4 text-xs text-slate-500">
        Medicines prescribed in MedPilot in the last {data.windowDays} days, matched with the drug database and joined with structured results. A flag is a prompt to review the
        prescription with the evidence shown; it is not an instruction, and the app does not know whether the patient takes the medicine.
      </p>
      <ReadNotices data={data} />
      {empty ? (
        <p className="text-sm text-slate-700">No prescription from the last {data.windowDays} days is on file for this patient, so nothing could be linked.</p>
      ) : (
        <div className="space-y-4">
          {data.flags.length > 0 ? (
            <ul className="space-y-2" aria-label="Medication review flags">
              {data.flags.map((flag) => (
                <FlagRow key={flag.id} flag={flag} />
              ))}
            </ul>
          ) : (
            <p className="text-sm font-semibold text-slate-700">No review flag was raised. This only means no rule found a signal; it does not mean every medicine is safe.</p>
          )}
          <NotChecked items={data.notChecked} />
          <NotEvaluated items={data.signalsNotEvaluated} />
          <Reviewed reviewed={data.reviewed} />
        </div>
      )}
      <details className="mt-4 text-[11px] text-slate-600">
        <summary className="cursor-pointer font-semibold text-blue-700">What this does not cover</summary>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {data.knownLimits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </details>
    </Panel>
  );
}
