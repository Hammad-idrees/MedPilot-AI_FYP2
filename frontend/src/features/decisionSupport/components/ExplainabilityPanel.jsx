/**
 * What the diagnosis model was given and what it was not. The diagnosis model is an external language model,
 * so this is transparency about inputs plus the model's own stated evidence, not numerical attribution.
 */
export function ExplainabilityPanel({ explainability }) {
  if (!explainability) return null;
  const { inputsSent, inputsEmpty, notSent, recordedButNotSent, limitations, method, truncated = [] } = explainability;

  return (
    <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
      <summary className="cursor-pointer list-none px-5 py-4 text-sm font-semibold text-slate-900">
        <span aria-hidden="true" className="mr-2 inline-block text-slate-500 transition-transform group-open:rotate-90">
          ▸
        </span>
        How this result was produced
        <span className="ml-2 text-xs font-normal text-slate-500">What the model saw and what it did not</span>
      </summary>
      <div className="space-y-4 border-t border-slate-100 px-5 py-4 text-sm text-slate-700">
        <p>{method}</p>

        <section>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Given to the model</h4>
          <dl className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
            {inputsSent.map((i) => (
              <div key={i.label} className="contents">
                <dt className="font-semibold text-slate-800">{i.label}</dt>
                <dd>{i.value}</dd>
              </div>
            ))}
          </dl>
          {inputsEmpty.length ? <p className="mt-1 text-xs text-slate-500">Left empty: {inputsEmpty.join(", ")}.</p> : null}
          {truncated.length ? (
            <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <p className="font-semibold">Some text was cut before it reached the model:</p>
              <ul className="list-disc pl-5">
                {truncated.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Not given to the model</h4>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {notSent.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          {recordedButNotSent.length ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This patient has {recordedButNotSent.join(" and ")} that the model did not see. Attach the relevant lab reports or add what matters to the additional notes, and run it again.
            </p>
          ) : null}
        </section>

        <section>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Limits</h4>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>
      </div>
    </details>
  );
}
