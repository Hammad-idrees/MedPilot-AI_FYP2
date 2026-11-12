const LINE_LABEL = { first: "First line", alternative: "Alternative", "add-on": "Add-on" };

function Section({ title, items, tone = "text-slate-700" }) {
  if (!items?.length) return null;
  return (
    <section>
      <h5 className="text-xs font-semibold text-slate-500">{title}</h5>
      <ul className={`mt-1 list-disc space-y-0.5 pl-5 text-sm ${tone}`}>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** The guideline content as a reviewer reads it: who it is for, what it matches, every regimen and source. */
export function GuidelinePreview({ content }) {
  const applies = [
    `Adults (${content.appliesTo?.minAge ?? 18}+)`,
    content.appliesTo?.sex === "FEMALE" ? "women only" : content.appliesTo?.sex === "MALE" ? "men only" : null,
    content.appliesTo?.notPregnant ? "not in pregnancy" : null,
  ].filter(Boolean);
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-medium text-slate-500">{content.category}</p>
        <h4 className="text-lg font-semibold text-slate-900">{content.name}</h4>
        <p className="mt-1 text-sm leading-relaxed text-slate-700">{content.summary}</p>
      </div>

      <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs font-semibold text-slate-500">Written for</dt>
          <dd className="text-slate-800">{applies.join(", ")}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">Matches diagnoses like</dt>
          <dd className="text-slate-800">{content.aliases?.join(", ") || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">Never used when the diagnosis says</dt>
          <dd className="text-slate-800">{content.excludes?.join(", ") || "—"}</dd>
        </div>
      </dl>

      <div className="space-y-3">
        {content.regimens?.map((r) => (
          <article key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h5 className="text-sm font-semibold text-slate-900">{r.label}</h5>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{LINE_LABEL[r.line] ?? r.line}</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">{r.when}</p>
            <ul className="mt-2 space-y-1.5">
              {r.drugs.map((d, i) => (
                <li key={i} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-semibold text-slate-900">{d.drugName}</span>{" "}
                  <span className="text-slate-700">{[d.dose, d.route, d.frequency, d.duration].filter(Boolean).join(", ")}</span>
                  {d.note ? <p className="mt-0.5 text-xs text-slate-500">{d.note}</p> : null}
                </li>
              ))}
            </ul>
            <Section title="Cautions" items={r.cautions} />
          </article>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Non-drug measures" items={content.nonDrug} />
        <Section title="Monitoring" items={content.monitoring} />
      </div>
      <Section title="Red flags" items={content.redFlags} tone="text-rose-800" />
      <p className="text-sm text-slate-700">
        <span className="font-semibold">Follow-up:</span> {content.followUp?.interval}
        {content.followUp?.note ? `. ${content.followUp.note}` : ""}
      </p>
      <Section title="Sources" items={content.sources?.map((s) => `${s.name}${s.year ? ` (${s.year})` : ""}`)} />
    </div>
  );
}
