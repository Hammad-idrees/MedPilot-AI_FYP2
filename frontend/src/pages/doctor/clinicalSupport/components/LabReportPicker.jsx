import { FlaskConical } from "lucide-react";
import { SectionLabel } from "./SectionLabel";

const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

function ReportRow({ report, checked, onToggle }) {
  const results = report.results || [];
  const { abnormalCount = 0, criticalCount = 0 } = report.summary || {};
  const preview = results.slice(0, 4).map((r) => r.testName).join(", ");
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition ${
        checked ? "border-blue-300 bg-blue-50/50" : "border-slate-200 bg-white hover:border-slate-300"
      }`}
    >
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        checked={checked}
        onChange={() => onToggle(report.id)}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-800">
          {dateFmt.format(new Date(report.reportDate))}
          {report.labName ? <span className="font-normal text-slate-500"> · {report.labName}</span> : null}
        </span>
        <span className="mt-0.5 block text-xs text-slate-500">
          {results.length} test{results.length === 1 ? "" : "s"}
          {criticalCount ? <span className="font-semibold text-rose-700"> · {criticalCount} critical</span> : null}
          {abnormalCount - criticalCount > 0 ? <span className="font-medium text-amber-700"> · {abnormalCount - criticalCount} abnormal</span> : null}
          {!abnormalCount && results.length ? <span> · all normal</span> : null}
          <span> · {report.source === "OCR" ? "scanned" : "entered by hand"}</span>
        </span>
        {preview ? (
          <span className="mt-1 block truncate text-xs text-slate-400">
            {preview}
            {results.length > 4 ? ` +${results.length - 4} more` : ""}
          </span>
        ) : null}
      </span>
    </label>
  );
}

// The doctor decides which lab reports the diagnosis uses: none, one or several. Nothing is attached by default.
// Every result of a selected report is given to the statistical model, and the report lists each one as used or not.
export function LabReportPicker({ patientId, reports, isLoading, error, selectedIds, onChange }) {
  const toggle = (id) => onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  const allSelected = reports.length > 0 && selectedIds.length === reports.length;

  let body;
  if (!patientId) {
    body = <p className="text-xs text-slate-400">Select a patient to see their lab reports.</p>;
  } else if (isLoading) {
    body = <p className="text-xs text-slate-400">Loading lab reports…</p>;
  } else if (error) {
    body = <p className="text-xs text-red-600">{error}. The diagnosis can still run without lab results.</p>;
  } else if (!reports.length) {
    body = <p className="text-xs text-slate-400">No lab reports on record for this patient.</p>;
  } else {
    body = (
      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
        {reports.map((r) => (
          <ReportRow key={r.id} report={r} checked={selectedIds.includes(r.id)} onToggle={toggle} />
        ))}
      </div>
    );
  }

  return (
    <div>
      <SectionLabel icon={FlaskConical}>Lab reports for the diagnosis</SectionLabel>
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          {reports.length
            ? selectedIds.length
              ? `${selectedIds.length} of ${reports.length} attached`
              : "None attached: the diagnosis will not use any lab results"
            : "Optional"}
        </p>
        {reports.length ? (
          <button
            type="button"
            className="text-xs font-semibold text-blue-700 hover:underline"
            onClick={() => onChange(allSelected ? [] : reports.map((r) => r.id))}
          >
            {allSelected ? "Clear" : "Attach all"}
          </button>
        ) : null}
      </div>
      {body}
      {selectedIds.length ? (
        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
          Every result in the selected reports, scanned or entered by hand, is used by the statistical model; the report lists each
          one as used or not used, with the reason. If you add an AI explanation, the AI also receives the test names, values, units,
          reference ranges, flags and how many days ago, but never the laboratory&apos;s name, report notes or exact dates.
        </p>
      ) : null}
    </div>
  );
}
