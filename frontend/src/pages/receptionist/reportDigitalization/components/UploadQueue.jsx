const STATUS_META = {
  pending:    { label: "Pending",    cls: "bg-slate-100 text-slate-600",   dot: "bg-slate-400" },
  processing: { label: "Processing", cls: "bg-blue-100 text-blue-700",     dot: "bg-blue-500 animate-pulse" },
  processed:  { label: "Processed",  cls: "bg-emerald-100 text-emerald-700", dot: "bg-emerald-500" },
  error:      { label: "Error",      cls: "bg-red-100 text-red-700",       dot: "bg-red-500" },
};

function FileIcon({ type }) {
  const isPdf = type === "application/pdf";
  return (
    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${isPdf ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-600"}`}>
      {isPdf ? "PDF" : "IMG"}
    </div>
  );
}

function formatBytes(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadQueue({ items, onRemove, onSelect, selectedIdx }) {
  if (!items.length) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Upload Queue</h2>
        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-blue-100">
          {items.length} file{items.length > 1 ? "s" : ""}
        </span>
      </div>
      <ul className="divide-y divide-slate-50">
        {items.map((item, idx) => {
          const meta = STATUS_META[item.status] || STATUS_META.pending;
          const isSelected = idx === selectedIdx;
          return (
            <li
              key={item.id}
              onClick={() => onSelect(idx)}
              className={[
                "flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors",
                isSelected ? "bg-blue-50/60" : "hover:bg-slate-50",
              ].join(" ")}
            >
              <FileIcon type={item.file.type} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900">{item.file.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">{formatBytes(item.file.size)}</p>
              </div>
              <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                {meta.label}
              </span>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onRemove(idx); }}
                className="ml-1 rounded-md p-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
