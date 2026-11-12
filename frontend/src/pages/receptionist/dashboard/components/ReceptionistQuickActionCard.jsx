function IconAdd() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
      <path
        d="M12 8v8M8 12h8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconAssign() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
        stroke="currentColor"
        strokeWidth="2"
      />
      <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="2" />
      <path
        d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconOcr() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconDelete() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <polyline
        points="3 6 5 6 21 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
        stroke="currentColor"
        strokeWidth="2"
      />
      <line x1="10" y1="11" x2="10" y2="17" stroke="currentColor" strokeWidth="2" />
      <line x1="14" y1="11" x2="14" y2="17" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function IconArrow() {
  return (
    <svg
      className="h-5 w-5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 12h14M13 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ACTIONS = {
  add: { Icon: IconAdd },
  assign: { Icon: IconAssign },
  delete: { Icon: IconDelete },
  ocr: { Icon: IconOcr },
};

export function ReceptionistQuickActionCard({
  title,
  description,
  onClick,
  variant = "primary",
  action = "add",
}) {
  const isPrimary = variant === "primary";
  const { Icon } = ACTIONS[action] || ACTIONS.add;

  const base =
    "group relative w-full overflow-hidden rounded-2xl border text-left transition-all duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.99]";

  const primaryStyles =
    "border-blue-600/30 bg-linear-to-br from-[#2563EB] via-[#2563EB] to-[#1d4ed8] p-5 text-white shadow-md shadow-blue-500/25 hover:-translate-y-1 hover:shadow-lg hover:shadow-blue-500/35 focus-visible:ring-blue-500";

  const assignStyles =
    "border-slate-200 bg-white p-5 text-(--text) shadow-sm hover:-translate-y-1 hover:border-blue-300 hover:bg-linear-to-br hover:from-white hover:to-blue-50/80 hover:shadow-md focus-visible:ring-blue-500";

  const deleteStyles =
    "border-slate-200 bg-white p-5 text-(--text) shadow-sm hover:-translate-y-1 hover:border-rose-200 hover:bg-linear-to-br hover:from-white hover:to-rose-50/60 hover:shadow-md focus-visible:ring-rose-400";

  const cardClass = isPrimary
    ? `${base} ${primaryStyles}`
    : action === "delete"
      ? `${base} ${deleteStyles}`
      : `${base} ${assignStyles}`;

  const iconWrapPrimary =
    "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white shadow-inner ring-1 ring-white/30 backdrop-blur-sm transition group-hover:bg-white/30 group-hover:ring-white/40";

  const iconWrapAssign =
    "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 shadow-inner ring-1 ring-blue-100/80 transition group-hover:scale-105 group-hover:bg-blue-100 group-hover:text-blue-800";

  const iconWrapDelete =
    "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 shadow-inner ring-1 ring-slate-200/80 transition group-hover:scale-105 group-hover:bg-rose-100 group-hover:text-rose-700 group-hover:ring-rose-200/80";

  const iconWrapClass = isPrimary
    ? iconWrapPrimary
    : action === "delete"
      ? iconWrapDelete
      : iconWrapAssign;

  const titleClass = isPrimary
    ? "text-base font-bold tracking-tight text-white"
    : "text-base font-bold tracking-tight text-slate-900";

  const descClass = isPrimary
    ? "mt-1.5 text-sm leading-relaxed text-blue-50/95"
    : "mt-1.5 text-sm leading-relaxed text-slate-600 group-hover:text-slate-700";

  const arrowClass = isPrimary
    ? "text-white/70 group-hover:text-white"
    : action === "delete"
      ? "text-slate-500 group-hover:text-rose-600"
      : "text-slate-500 group-hover:text-blue-600";

  return (
    <button type="button" onClick={onClick} className={cardClass}>
      {!isPrimary ? (
        <div
          className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background:
              action === "delete"
                ? "rgba(244, 63, 94, 0.15)"
                : "rgba(59, 130, 246, 0.12)",
          }}
          aria-hidden="true"
        />
      ) : (
        <div
          className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl transition-opacity group-hover:opacity-80"
          aria-hidden="true"
        />
      )}

      <div
        className={[
          "pointer-events-none absolute bottom-0 left-0 right-0 h-0.5 origin-left scale-x-0 bg-linear-to-r transition-transform duration-300 group-hover:scale-x-100",
          isPrimary
            ? "from-white/40 to-sky-200/90"
            : action === "delete"
              ? "from-rose-400 to-rose-600"
              : "from-blue-400 to-indigo-600",
        ].join(" ")}
        aria-hidden="true"
      />

      <div className="relative flex items-start gap-4">
        <div className={iconWrapClass}>
          <Icon />
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className={titleClass}>{title}</h3>
              <p className={descClass}>{description}</p>
            </div>
            <span className={`pt-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 ${arrowClass}`}>
              <IconArrow />
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}
