import { useEffect, useRef } from "react";
import { Button } from "../../../../components/ui/Button";

// A confirmation the user must answer before something that changes what doctors see. Escape cancels, and focus starts
// on the safe choice.
export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel, busy = false }) {
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body" className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="confirm-title" className="text-base font-extrabold text-slate-900">{title}</h2>
        <div id="confirm-body" className="space-y-2 text-sm text-slate-600">{children}</div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            Cancel
          </button>
          <Button onClick={onConfirm} disabled={busy}>{busy ? "Working…" : confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}
