import { Siren } from "lucide-react";

export function UrgentFlagsCard({ flags = [] }) {
  if (!flags?.length) return null;
  return (
    <div role="alert" className="overflow-hidden rounded-2xl border border-rose-200 bg-rose-50 shadow-sm">
      <div className="flex items-center gap-3 bg-rose-600 px-5 py-3 text-white">
        <Siren size={20} aria-hidden="true" />
        <h3 className="text-base font-semibold">Red flags: act on these first</h3>
        <span className="ml-auto rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">{flags.length}</span>
      </div>
      <ul className="grid gap-x-8 gap-y-2 px-5 py-4 md:grid-cols-2">
        {flags.map((f, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm leading-snug text-rose-900">
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
            <span>{f}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
