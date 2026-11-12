import { useMemo, useState } from "react";

export function PatientLinker({ patients, linkedPatient, onLink, isLoading }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return patients.slice(0, 8);
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          (p.cnic || "").toLowerCase().includes(q) ||
          String(p.id).includes(q),
      )
      .slice(0, 10);
  }, [patients, query]);

  const select = (p) => {
    onLink(p);
    setQuery(p.fullName);
    setOpen(false);
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Link to Patient</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Search by name, CNIC or ID and link this report to their record.
        </p>
      </div>
      <div className="p-4">
        {linkedPatient ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                {(linkedPatient.fullName || "P").split(" ").filter(Boolean).slice(0, 2).map(p => p[0]).join("")}
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">{linkedPatient.fullName}</p>
                <p className="text-[11px] text-slate-500">ID #{linkedPatient.id} · {linkedPatient.bloodGroup || "—"}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => { onLink(null); setQuery(""); }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Change
            </button>
          </div>
        ) : (
          <div className="relative">
            <div className="relative">
              <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                value={query}
                disabled={isLoading}
                onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                placeholder="Search patient name or CNIC…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>
            {open && filtered.length > 0 && (
              <ul className="absolute z-10 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                {isLoading ? (
                  <li className="px-4 py-3 text-sm text-slate-500">Loading patients…</li>
                ) : (
                  filtered.map((p) => (
                    <li
                      key={p.id}
                      onMouseDown={() => select(p)}
                      className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-blue-50"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[10px] font-bold text-blue-700">
                        {(p.fullName || "P").split(" ").filter(Boolean).slice(0, 2).map(s => s[0]).join("")}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{p.fullName}</p>
                        <p className="text-[10px] text-slate-500">ID #{p.id} · {p.cnic || "—"}</p>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
