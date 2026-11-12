const STATUS = {
  DRAFT: { label: "Awaiting review", cls: "bg-amber-100 text-amber-800" },
  PUBLISHED: { label: "Published", cls: "bg-emerald-100 text-emerald-800" },
  REJECTED: { label: "Rejected", cls: "bg-rose-100 text-rose-800" },
  RETIRED: { label: "Retired", cls: "bg-slate-100 text-slate-600" },
};

export function StatusChip({ status }) {
  const s = STATUS[status] ?? { label: status, cls: "bg-slate-100 text-slate-600" };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>;
}
