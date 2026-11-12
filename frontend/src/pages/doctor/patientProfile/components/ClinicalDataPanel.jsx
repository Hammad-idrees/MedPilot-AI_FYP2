import { usePatientClinicalData } from "../../../../features/clinicalData/hooks/usePatientClinicalData";
import { ConsultationNoteButton } from "./ConsultationNoteButton";
import { LabsSection } from "./LabsSection";
import { VisitsSection } from "./VisitsSection";
import { VitalsSection } from "./VitalsSection";
import { FlagBadge } from "./clinicalDataUi";
import { fmtDate } from "./clinicalDataFormat";

function AbnormalBanner({ results }) {
  if (results.length === 0) return null;
  const critical = results.filter((r) => r.flag.startsWith("CRITICAL"));

  return (
    <div className={`rounded-2xl border px-5 py-4 ${critical.length ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`}>
      <p className={`text-sm font-bold ${critical.length ? "text-red-700" : "text-amber-800"}`}>
        {critical.length
          ? `${critical.length} critical result${critical.length > 1 ? "s need" : " needs"} attention`
          : `${results.length} abnormal result${results.length > 1 ? "s" : ""} on file`}
      </p>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {results.slice(0, 8).map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-1.5 text-xs">
            <span className="font-semibold text-slate-700">
              {r.testName} · {r.value} {r.unit}
              <span className="ml-1 font-medium text-slate-500">{fmtDate(r.reportDate)}</span>
            </span>
            <FlagBadge flag={r.flag} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClinicalDataPanel({ patientId }) {
  const { data, isLoading, error, refresh } = usePatientClinicalData(patientId);

  if (isLoading && !data) return <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">{error}</div>
    );
  }
  if (!data) return null;

  return (
    <div className="space-y-4">
      <ConsultationNoteButton patientId={patientId} />
      <AbnormalBanner results={data.abnormalResults} />
      <VitalsSection patientId={patientId} vitals={data.vitals} onChanged={refresh} />
      <LabsSection patientId={patientId} labReports={data.labReports} onChanged={refresh} />
      <VisitsSection patientId={patientId} visits={data.visits} onChanged={refresh} />
    </div>
  );
}
