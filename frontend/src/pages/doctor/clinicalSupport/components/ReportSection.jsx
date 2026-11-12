// One numbered section of the diagnosis report: an icon, a clear heading and a one-line description.
export function ReportSection({ number, title, description, icon: Icon = null, children }) {
  const id = `report-section-${number}`;
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex items-start gap-3">
        {Icon ? (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-100">
            <Icon size={20} aria-hidden="true" />
          </span>
        ) : null}
        <div>
          <h3 id={id} className="text-lg font-semibold leading-tight text-slate-900">
            <span className="mr-1.5 text-slate-400" aria-hidden="true">
              {number}.
            </span>
            {title}
          </h3>
          {description ? <p className="mt-0.5 text-sm text-slate-500">{description}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}
