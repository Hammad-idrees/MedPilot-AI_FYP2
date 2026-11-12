export function CalculatorResult({ result }) {
  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4" aria-label="Result">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-3xl font-extrabold text-slate-900">{result.value}</span>
        <span className="text-sm text-slate-600">{result.unit}</span>
        <span className="ml-auto rounded-full bg-white px-3 py-1 text-xs font-bold text-blue-800 ring-1 ring-blue-200">{result.category}</span>
      </div>
      <p className="text-sm text-slate-800">{result.interpretation}</p>
      {result.notes?.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-600">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-[11px] text-slate-500">Source: {result.basis}</p>
    </section>
  );
}
