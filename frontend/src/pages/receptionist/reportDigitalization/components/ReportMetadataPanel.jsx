function MetaField({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</div>
      <div className="mt-0.5 truncate text-sm font-semibold text-slate-800">{value || "—"}</div>
    </div>
  );
}

export function ReportMetadataPanel({ metadata }) {
  if (!metadata) return null;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Report Metadata</h2>
        <p className="mt-0.5 text-xs text-slate-500">Auto-extracted header information</p>
      </div>
      <div className="grid grid-cols-2 gap-3 p-4">
        <MetaField label="Report type"       value={metadata.reportType} />
        <MetaField label="Lab name"           value={metadata.labName} />
        <MetaField label="Lab date"           value={metadata.labDate} />
        <MetaField label="Referring physician" value={metadata.referringPhysician} />
      </div>
    </div>
  );
}
