import { Panel } from "./riskUi";
import { formatDate } from "./riskFormat";

// Every status has a word and a mark as well as a colour.
const STATUS_META = {
  overdue: { text: "Overdue", mark: "!", pill: "bg-red-100 text-red-700 ring-red-200" },
  due_soon: { text: "Due soon", mark: "◔", pill: "bg-amber-100 text-amber-800 ring-amber-200" },
  unknown: { text: "Cannot judge", mark: "?", pill: "bg-slate-100 text-slate-600 ring-slate-200" },
  ok: { text: "Up to date", mark: "✓", pill: "bg-emerald-100 text-emerald-700 ring-emerald-200" },
};

function StatusPill({ status }) {
  const meta = STATUS_META[status] ?? STATUS_META.unknown;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ${meta.pill}`}>
      <span aria-hidden="true">{meta.mark}</span>
      {meta.text}
    </span>
  );
}

function FollowUpControl({ gap, pending, error, onAdd }) {
  if (gap.status === "ok") return null;
  if (gap.openFollowUp) {
    return <p className="text-xs font-semibold text-emerald-700">Follow-up open, due {formatDate(gap.openFollowUp.dueDate)}</p>;
  }
  return (
    <div>
      <button
        type="button"
        onClick={() => onAdd(gap.ruleId)}
        disabled={pending}
        aria-label={`Add follow-up for ${gap.label}`}
        className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Adding…" : "Add follow-up"}
      </button>
      {error ? (
        <p role="alert" className="mt-1 text-xs font-semibold text-red-700">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}

function GapRow({ gap, pending, error, onAdd }) {
  return (
    <li className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-900">{gap.label}</p>
        <StatusPill status={gap.status} />
      </div>
      <p className="text-xs text-slate-700">{gap.why}</p>
      <p className="text-[11px] text-slate-500">
        {gap.lastDone ? `Last done ${formatDate(gap.lastDone)}` : "Not recorded"}
        {gap.dueBy ? ` · due by ${formatDate(gap.dueBy)}` : ""}
      </p>
      <details className="text-[11px] text-slate-600">
        <summary className="cursor-pointer font-semibold text-blue-700">Where this rule comes from</summary>
        <p className="mt-1">{gap.source}</p>
        {gap.note ? <p className="mt-1 font-semibold text-amber-800">{gap.note}</p> : null}
      </details>
      <FollowUpControl gap={gap} pending={pending} error={error} onAdd={onAdd} />
    </li>
  );
}

export function CareGapsPanel({ careGaps }) {
  const { data, isLoading, error, addFollowUp, pendingRuleId, actionError } = careGaps;
  if (isLoading && !data) return <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  if (error) return <p className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">{error}</p>;
  if (!data) return null;

  const open = data.gaps.filter((g) => g.status !== "ok");
  const done = data.gaps.filter((g) => g.status === "ok");
  const row = (gap) => (
    <GapRow key={gap.ruleId} gap={gap} pending={pendingRuleId === gap.ruleId} error={actionError?.ruleId === gap.ruleId ? actionError : null} onAdd={addFollowUp} />
  );

  return (
    <Panel title="Care gaps">
      <p className="mb-4 text-xs text-slate-500">
        Checks the record says are due, from fixed rules and structured data only: the risk profile&apos;s known-diabetes flag, lab results and vitals. A
        check with no result in the last 5 years is shown as not recorded and overdue.
      </p>
      {data.gaps.length === 0 ? (
        <p className="text-sm text-slate-700">
          No care-gap rule applies yet: the risk profile does not record diabetes and no HbA1c of 6.5% or more is on file. This does not mean nothing is due.
        </p>
      ) : (
        <div className="space-y-4">
          {open.length > 0 ? (
            <ul className="space-y-2" aria-label="Care gaps that need action">
              {open.map(row)}
            </ul>
          ) : (
            <p className="text-sm font-semibold text-emerald-700">Every check that applies is up to date.</p>
          )}
          {done.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-xs font-semibold text-blue-700">{done.length} up to date</summary>
              <ul className="mt-2 space-y-2" aria-label="Care gaps that are up to date">
                {done.map(row)}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
