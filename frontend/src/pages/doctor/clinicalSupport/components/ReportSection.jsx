// One numbered section of the diagnosis report, as its own card: an icon, a clear heading and a one-line description.
// `anchor` lets the report's section menu jump to it.
export function ReportSection({ number, title, description, icon: Icon = null, anchor, children }) {
  const id = `report-section-${number}`;
  return (
    <section id={anchor} aria-labelledby={id} className="scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        {Icon ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-100">
            <Icon size={18} aria-hidden="true" />
          </span>
        ) : null}
        <div className="min-w-0">
          <h3 id={id} className="text-base font-semibold leading-tight text-slate-900">
            <span className="mr-1.5 font-medium text-slate-400" aria-hidden="true">
              {number}.
            </span>
            {title}
          </h3>
          {description ? <p className="mt-0.5 text-[13px] leading-snug text-slate-500">{description}</p> : null}
        </div>
      </div>
      <div className="space-y-4 px-5 py-5">{children}</div>
    </section>
  );
}
