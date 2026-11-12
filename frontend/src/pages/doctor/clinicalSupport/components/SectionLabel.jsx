// A group heading inside the case form, with an optional icon.
export function SectionLabel({ children, icon: Icon = null }) {
  return (
    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
      {Icon ? (
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
          <Icon size={15} aria-hidden="true" />
        </span>
      ) : null}
      {children}
    </h3>
  );
}
