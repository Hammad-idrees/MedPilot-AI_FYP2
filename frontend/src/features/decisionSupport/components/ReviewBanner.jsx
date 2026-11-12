/** Says plainly that the curated content has not been clinically reviewed. Shown wherever a plan or lab suggestion appears. */
export function ReviewBanner({ reviewStatus, children }) {
  if (!reviewStatus || reviewStatus.reviewed) return null;
  return (
    <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
      <span className="font-bold">{reviewStatus.label}.</span> {reviewStatus.message}
      {children ? <span className="mt-1 block">{children}</span> : null}
    </div>
  );
}
