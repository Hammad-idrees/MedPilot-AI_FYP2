import { describeChanges } from "../../../../features/predictive/settingsDraft";

export function SettingsHistory({ history }) {
  if (history.length === 0) return <p className="text-sm text-slate-500">No changes yet: the shipped defaults are in use.</p>;
  return (
    <ol className="space-y-3" aria-label="Settings change history">
      {history.map((entry) => (
        <li key={entry.version} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-bold text-slate-800">Version {entry.version}</span>
            <span className="text-xs text-slate-500">
              {new Date(entry.changedAt).toLocaleString()} by {entry.changedBy?.fullName ?? "a removed account"}
            </span>
          </p>
          <p className="mt-1 text-slate-700">Reason: {entry.reason}</p>
          <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">
            {describeChanges(entry.oldValues, entry.newValues).map((line) => <li key={line}>{line}</li>)}
          </ul>
        </li>
      ))}
    </ol>
  );
}
