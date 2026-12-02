// Why a patient ranks where they do: every part of the score, in points, so the order can be checked by hand.
export function PriorityReason({ priority }) {
  return (
    <details className="mt-1 px-3 text-[11px] text-slate-600">
      <summary className="cursor-pointer font-semibold text-blue-700">Why this rank (priority {priority.score})</summary>
      <ul className="mt-1 space-y-1" aria-label="Priority score parts">
        {priority.components.map((c) => (
          <li key={c.key}>
            <span className="font-bold">+{c.points}</span> {c.label}
            {c.detail ? <span className="block text-slate-500">{c.detail}</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
