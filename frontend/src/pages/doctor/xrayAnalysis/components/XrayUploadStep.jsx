import { useRef, useState } from "react";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/jpg"];
const ACCEPTED_EXT = ".jpg,.jpeg,.png";

const TIPS = [
  "Ensure the X-ray is a frontal (PA or AP) chest view for best results.",
  "Higher resolution scans yield more accurate AI detection.",
  "DICOM exports saved as PNG/JPG are fully supported.",
  "Remove any physical labels or stickers from the scan before uploading.",
];

export function XrayUploadStep({ onFile }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(null);

  const process = (file) => {
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Only JPG and PNG chest X-ray images are accepted.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("File is too large. Maximum size is 20 MB.");
      return;
    }
    setError(null);
    onFile(file);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    process(e.dataTransfer.files[0]);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      {/* Header */}
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-lg shadow-indigo-200">
          <svg className="h-8 w-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        </div>
        <h2 className="text-xl font-extrabold text-slate-900">Upload Chest X-ray</h2>
        <p className="mt-1 text-sm text-slate-500">
          Step 1 of 2 — Upload a chest X-ray image for AI-assisted analysis
        </p>
      </div>

      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        className={[
          "relative flex cursor-pointer flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed px-8 py-14 text-center transition-all duration-200 select-none",
          dragging
            ? "border-indigo-400 bg-indigo-50/80 shadow-inner"
            : "border-slate-200 bg-slate-50/50 hover:border-indigo-300 hover:bg-indigo-50/30",
        ].join(" ")}
      >
        <input
          ref={inputRef}
          type="file"
          aria-label="Choose a chest X-ray image"
          accept={ACCEPTED_EXT}
          className="sr-only"
          onChange={(e) => process(e.target.files[0])}
        />

        {/* Decorative glow */}
        <div className="pointer-events-none absolute inset-0 rounded-3xl"
          style={{ background: dragging ? "radial-gradient(ellipse at 50% 50%, rgba(99,102,241,0.08) 0%, transparent 70%)" : "none" }} />

        <div className={`flex h-20 w-20 items-center justify-center rounded-2xl transition-all ${dragging ? "bg-indigo-100 text-indigo-600 scale-110" : "bg-slate-100 text-slate-500"}`}>
          <svg className="h-10 w-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
              d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
        </div>

        <div>
          <p className="text-base font-bold text-slate-700">
            {dragging ? "Release to analyse" : "Drag & drop your chest X-ray here"}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            or{" "}
            <span className="font-semibold text-indigo-600">browse files</span>
            {" "}— JPG, PNG up to 20 MB
          </p>
        </div>

        <div className="flex items-center gap-3">
          {["JPG", "PNG", "DICOM→PNG"].map((t) => (
            <span key={t} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-500">
              {t}
            </span>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          {error}
        </div>
      )}

      {/* Tips */}
      <div className="rounded-2xl border border-slate-100 bg-white px-5 py-4 shadow-sm">
        <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-500">Scan quality tips</p>
        <ul className="space-y-2">
          {TIPS.map((tip, i) => (
            <li key={i} className="flex items-start gap-2.5 text-xs text-slate-600">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[9px] font-extrabold text-indigo-700">
                {i + 1}
              </span>
              {tip}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
