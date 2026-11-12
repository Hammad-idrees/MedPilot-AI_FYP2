export function ProcessingStatus({ status, message }) {
  if (status === "processing") {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50/70 px-5 py-4 shadow-sm">
        <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-300 opacity-60" />
          <svg className="relative h-5 w-5 animate-spin text-blue-600" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-semibold text-blue-800">Processing report…</p>
          <p className="text-xs text-blue-600">
            OCR is reading the document. This may take a few seconds.
          </p>
        </div>
      </div>
    );
  }

  if (status === "processed") {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 px-5 py-3 shadow-sm">
        <svg className="h-5 w-5 shrink-0 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <p className="text-sm font-semibold text-emerald-800">
          Report processed — review and save results below.
        </p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50/70 px-5 py-3 shadow-sm">
        <svg className="h-5 w-5 shrink-0 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
        </svg>
        <div>
          <p className="text-sm font-semibold text-red-700">
            Processing failed — please retry or try a clearer scan.
          </p>
          {message && <p className="mt-0.5 text-xs text-red-600">{message}</p>}
        </div>
      </div>
    );
  }

  return null;
}
