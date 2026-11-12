const FLAG_STYLES = {
  NORMAL: { label: "Normal", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  LOW: { label: "Low", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  HIGH: { label: "High", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  CRITICAL_LOW: { label: "Critical low", cls: "bg-red-50 text-red-700 ring-red-300" },
  CRITICAL_HIGH: { label: "Critical high", cls: "bg-red-50 text-red-700 ring-red-300" },
  NO_REFERENCE: { label: "Reference not available", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export function FlagBadge({ flag }) {
  const { label, cls } = FLAG_STYLES[flag] || FLAG_STYLES.NO_REFERENCE;
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${cls}`}>
      {label}
    </span>
  );
}

export function Section({ title, action, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        {action}
      </header>
      <div className="space-y-4 p-5">{children}</div>
    </section>
  );
}

export function GhostButton({ children, ...props }) {
  return (
    <button
      type="button"
      className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50"
      {...props}
    >
      {children}
    </button>
  );
}

export function PrimaryButton({ children, ...props }) {
  return (
    <button
      className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      {...props}
    >
      {children}
    </button>
  );
}

export const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

export function ErrorLine({ message }) {
  return message ? <p className="text-xs font-semibold text-red-600">{message}</p> : null;
}
