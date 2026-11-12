import { DiagnosisCard } from "./DiagnosisCard";
import { DifferentialConfidenceBar } from "./DifferentialConfidenceBar";

export function DifferentialList({ differentials = [], patientId }) {
  if (!differentials.length) {
    return <p className="rounded-xl border border-slate-200 bg-white py-6 text-center text-sm text-slate-500">No differentials returned by the model.</p>;
  }
  return (
    <div className="space-y-3">
      <DifferentialConfidenceBar differentials={differentials} />
      {differentials.map((d, i) => (
        <DiagnosisCard key={`${d.rank}-${d.diagnosis}-${i}`} d={d} index={i} patientId={patientId} />
      ))}
    </div>
  );
}
