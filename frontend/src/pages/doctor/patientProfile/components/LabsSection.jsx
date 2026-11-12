import { useMemo, useState } from "react";
import { useReferenceRanges } from "../../../../features/clinicalData/hooks/usePatientClinicalData";
import { LabEntryForm } from "./LabEntryForm";
import { LabTrendChart } from "./LabTrendChart";
import { FlagBadge, GhostButton, Section, fieldCls } from "./clinicalDataUi";
import { fmtDate, isAbnormalFlag } from "./clinicalDataFormat";

function LabReportCard({ report }) {
  const { abnormalCount, criticalCount } = report.summary;

  return (
    <article className={`rounded-xl border ${criticalCount ? "border-red-200" : "border-slate-200"}`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <p className="text-sm font-bold text-slate-800">
          {fmtDate(report.reportDate)}
          {report.labName ? <span className="font-medium text-slate-500"> · {report.labName}</span> : null}
        </p>
        <p className="text-xs font-semibold">
          {criticalCount > 0 && <span className="mr-2 text-red-600">{criticalCount} critical</span>}
          <span className={abnormalCount ? "text-amber-700" : "text-emerald-700"}>
            {abnormalCount ? `${abnormalCount} abnormal` : "All within range"}
          </span>
        </p>
      </header>
      <table className="w-full text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2">Test</th>
            <th>Result</th>
            <th>Reference</th>
            <th className="pr-4">Flag</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {report.results.map((r) => (
            <tr key={r.id} className={isAbnormalFlag(r.flag) ? "bg-amber-50/40" : ""}>
              <td className="px-4 py-2 font-semibold text-slate-700">{r.testName}</td>
              <td className="font-bold text-slate-900">
                {r.value} <span className="font-medium text-slate-500">{r.unit}</span>
              </td>
              <td className="text-slate-500">
                {r.refLow == null && r.refHigh == null ? "—" : `${r.refLow ?? "<"} – ${r.refHigh ?? ">"}`}
              </td>
              <td className="pr-4">
                <FlagBadge flag={r.flag} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}

export function LabsSection({ patientId, labReports, onChanged }) {
  const tests = useReferenceRanges();
  const [adding, setAdding] = useState(false);
  const [trendCode, setTrendCode] = useState("");

  const charted = useMemo(() => {
    const counts = new Map();
    labReports.forEach((report) =>
      report.results.forEach((r) => {
        const entry = counts.get(r.testCode) || { testCode: r.testCode, testName: r.testName, count: 0 };
        counts.set(r.testCode, { ...entry, count: entry.count + 1 });
      }),
    );
    return [...counts.values()].filter((t) => t.count >= 2);
  }, [labReports]);

  const selectedTrend = charted.some((t) => t.testCode === trendCode) ? trendCode : charted[0]?.testCode || "";

  return (
    <Section
      title={`Lab reports (${labReports.length})`}
      action={!adding && <GhostButton onClick={() => setAdding(true)}>+ Enter lab results</GhostButton>}
    >
      {adding && (
        <LabEntryForm
          patientId={patientId}
          tests={tests}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}

      {charted.length > 0 && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Trend</p>
            <select className={`${fieldCls} w-auto`} value={selectedTrend} onChange={(e) => setTrendCode(e.target.value)}>
              {charted.map((t) => (
                <option key={t.testCode} value={t.testCode}>
                  {t.testName} ({t.count} results)
                </option>
              ))}
            </select>
          </div>
          <LabTrendChart patientId={patientId} testCode={selectedTrend} />
        </div>
      )}

      {labReports.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-500">No lab reports yet</p>
      ) : (
        <div className="space-y-3">
          {labReports.map((report) => (
            <LabReportCard key={report.id} report={report} />
          ))}
        </div>
      )}
    </Section>
  );
}
