export function PriorityList({ patients, onOpen }) {
  if (!patients.length) return <p className="text-sm text-slate-600">No assigned adult patients were found.</p>;
  return (
    <ol className="space-y-2">
      {patients.map((p, i) => (
        <li key={p.id} className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-800">
                {i + 1}. {p.fullName}
              </p>
              <p className="text-xs text-slate-500">
                {p.age} yrs · priority score {p.score}
              </p>
            </div>
            <button
              type="button"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              onClick={() => onOpen({ id: p.id, name: p.fullName })}
            >
              Open
            </button>
          </div>
          <ul className="mt-2 list-disc pl-5 text-xs text-slate-600">
            {(p.components || [])
              .filter((c) => c.points > 0)
              .map((c) => (
                <li key={c.key}>
                  {c.label} (+{c.points})
                </li>
              ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
