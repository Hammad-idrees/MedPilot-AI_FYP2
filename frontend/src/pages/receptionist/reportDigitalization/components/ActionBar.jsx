export function ActionBar({ onEdit, onExport, onSave, editMode, disabled, isSaving, isExporting }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
      <span className="mr-auto text-xs font-medium text-slate-500">
        Review results above before saving to the patient record.
      </span>

      <button
        type="button"
        onClick={onEdit}
        disabled={disabled}
        className={[
          "flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-all",
          editMode
            ? "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"
            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
          disabled ? "cursor-not-allowed opacity-40" : "",
        ].join(" ")}
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
        {editMode ? "Done editing" : "Edit values"}
      </button>

      <button
        type="button"
        onClick={onExport}
        disabled={isExporting}
        className={[
          "flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 transition-all hover:bg-indigo-100",
          isExporting ? "cursor-wait opacity-60" : "",
        ].join(" ")}
      >
        {isExporting ? (
          <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
          </svg>
        ) : (
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        )}
        {isExporting ? "Exporting…" : "Export as PDF"}
      </button>

      <button
        type="button"
        onClick={onSave}
        disabled={disabled || isSaving}
        className={[
          "flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-md shadow-blue-500/30 transition-all hover:bg-blue-700 active:scale-[0.98]",
          disabled || isSaving ? "cursor-not-allowed opacity-50" : "",
        ].join(" ")}
      >
        {isSaving ? (
          <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
          </svg>
        ) : (
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        )}
        {isSaving ? "Saving…" : "Save to Patient Record"}
      </button>
    </div>
  );
}
