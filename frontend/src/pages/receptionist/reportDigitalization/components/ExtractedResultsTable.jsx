import { useState } from "react";

const LOW_CONFIDENCE = 85;

function StatusBadge({ status }) {
  if (status === "high") return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold text-red-700 ring-1 ring-red-200">
      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
      High
    </span>
  );
  if (status === "low") return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      Low
    </span>
  );
  if (status === "normal") return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      Normal
    </span>
  );
  return (
    <span
      title="No reference range available to compare against"
      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
      No range
    </span>
  );
}

function EditableCell({ value, editing, onChange }) {
  if (!editing) return <span className="text-sm text-slate-800">{value || "—"}</span>;
  return (
    <input
      type="text"
      defaultValue={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-lg border border-blue-300 bg-blue-50/50 px-2 py-1 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-200"
      autoFocus
    />
  );
}

const FIELDS = ["testName", "value", "unit", "referenceRange"];

// A unit that was not read from the report as printed has to be seen by the person verifying the row.
function UnitCell({ row }) {
  if (row.unitSource === "catalogue") {
    return (
      <span>
        {row.unit}
        <span data-testid="unit-from-catalogue" className="mt-0.5 block text-[10px] font-semibold text-amber-700">
          Printed unit unreadable{row.printedUnit ? ` ("${row.printedUnit}")` : ""}: the usual unit for this test is shown. Confirm it against the report.
        </span>
      </span>
    );
  }
  if (row.unitRecognised === false && !row.unit) {
    return (
      <span data-testid="unit-missing" className="text-[11px] font-semibold text-amber-700">
        Unit not read: check the report
      </span>
    );
  }
  return row.unit || "—";
}

// How the AI reading compared with the OCR for one row (only when the AI reader was used for this scan).
function AiCheckCell({ row, onUseAi }) {
  if (row.aiCheck === "agree") {
    return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">✓ AI agrees</span>;
  }
  if (row.aiCheck === "accepted") {
    return <span className="text-[11px] font-semibold text-violet-700">AI value used</span>;
  }
  if (row.aiCheck === "disagree") {
    return (
      <span className="flex flex-col items-start gap-1">
        <span className="text-[11px] font-semibold text-amber-800">
          AI read <span className="font-bold">{row.aiValue}</span>
        </span>
        {onUseAi ? (
          <button type="button" onClick={onUseAi} className="rounded-md bg-violet-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-violet-700">
            Use AI value
          </button>
        ) : null}
      </span>
    );
  }
  if (row.aiCheck === "ai_only") {
    return <span className="text-[11px] font-semibold text-violet-700">Found only by AI: check</span>;
  }
  return <span className="text-[11px] text-slate-400">Not seen by AI</span>;
}

export function ExtractedResultsTable({ rows, onUpdate, onDeleteRow, onAddRow, editMode }) {
  const [editingCell, setEditingCell] = useState(null);

  if (!rows) return null;

  const needsReview = rows.filter((r) => r.confidence != null && r.confidence < LOW_CONFIDENCE).length;
  const aiUsed = rows.some((r) => r.aiCheck);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Extracted Results</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {rows.length} test result{rows.length === 1 ? "" : "s"} extracted
            {needsReview > 0 && (
              <span className="ml-1.5 font-semibold text-amber-700">
                · {needsReview} low-confidence {needsReview === 1 ? "value" : "values"} to verify
              </span>
            )}
          </p>
        </div>
        {editMode && (
          <span className="flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-700 ring-1 ring-amber-100">
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Edit mode active
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">
          No test results were detected in this report.
          {editMode ? " Add them manually below." : " Click Edit to add them manually."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5 w-8">#</th>
                <th className="px-4 py-2.5">Test Name</th>
                <th className="px-4 py-2.5">Value</th>
                <th className="px-4 py-2.5">Unit</th>
                <th className="px-4 py-2.5">Reference Range</th>
                <th className="px-4 py-2.5">Status</th>
                {aiUsed && <th className="px-4 py-2.5">AI check</th>}
                {editMode && <th className="px-2 py-2.5 w-8" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map((row, idx) => {
                const isAbnormal = row.status === "high" || row.status === "low";
                const lowConfidence = row.confidence != null && row.confidence < LOW_CONFIDENCE;
                const cellKey = (field) => `${row.id}-${field}`;

                const rowClass = row.aiCheck === "disagree" || row.aiCheck === "ai_only"
                  ? "bg-violet-50/50 hover:bg-violet-50/70"
                  : isAbnormal
                  ? "bg-red-50/40 hover:bg-red-50/60"
                  : lowConfidence
                    ? "bg-amber-50/40 hover:bg-amber-50/60"
                    : "hover:bg-slate-50/70";

                return (
                  <tr key={row.id || idx} className={rowClass}>
                    <td className="px-4 py-3 text-xs font-medium text-slate-500">{idx + 1}</td>

                    {FIELDS.map((field) => (
                      <td key={field} className="px-4 py-3 text-slate-500">
                        {editMode ? (
                          <div onClick={() => setEditingCell(cellKey(field))}>
                            <EditableCell
                              value={row[field]}
                              editing={editingCell === cellKey(field)}
                              onChange={(v) => onUpdate(idx, field, v)}
                            />
                          </div>
                        ) : field === "testName" ? (
                          <span className="flex items-center gap-2 font-medium text-slate-900">
                            {row.testName}
                            {lowConfidence && (
                              <span
                                title={`OCR confidence ${Math.round(row.confidence)}% — check this row against the original report`}
                                className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-700 ring-1 ring-amber-200"
                              >
                                Verify
                              </span>
                            )}
                          </span>
                        ) : field === "value" ? (
                          <span className={`font-semibold ${isAbnormal ? "text-red-700" : "text-slate-700"}`}>
                            {row.qualifier ? `${row.qualifier} ` : ""}
                            {row.value}
                          </span>
                        ) : field === "unit" ? (
                          <UnitCell row={row} />
                        ) : (
                          row[field] || "—"
                        )}
                      </td>
                    ))}

                    <td className="px-4 py-3">
                      <StatusBadge status={row.status} />
                    </td>

                    {aiUsed && (
                      <td className="px-4 py-3">
                        <AiCheckCell
                          row={row}
                          onUseAi={
                            onUpdate && row.aiCheck === "disagree"
                              ? () => {
                                  onUpdate(idx, "value", row.aiValue);
                                  onUpdate(idx, "aiCheck", "accepted");
                                }
                              : null
                          }
                        />
                      </td>
                    )}

                    {editMode && (
                      <td className="px-2 py-3">
                        <button
                          type="button"
                          onClick={() => onDeleteRow(idx)}
                          title="Remove row"
                          className="rounded-md p-1 text-slate-300 hover:bg-red-50 hover:text-red-600"
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editMode && (
        <div className="border-t border-slate-100 px-5 py-3">
          <button
            type="button"
            onClick={onAddRow}
            className="flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add row
          </button>
          <p className="mt-1 text-[11px] text-slate-500">Status flags are recalculated from the value and range when you save.</p>
        </div>
      )}
    </div>
  );
}
