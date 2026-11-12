import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useLabTrend } from "../../../../features/clinicalData/hooks/usePatientClinicalData";
import { FlagBadge } from "./clinicalDataUi";
import { fmtDate, isAbnormalFlag } from "./clinicalDataFormat";

function Dot({ cx, cy, payload }) {
  if (cx == null || cy == null) return null;
  return <circle cx={cx} cy={cy} r={5} fill={isAbnormalFlag(payload.flag) ? "#dc2626" : "#2563eb"} stroke="#fff" strokeWidth={2} />;
}

export function LabTrendChart({ patientId, testCode }) {
  const trend = useLabTrend(patientId, testCode);

  if (!trend) return <div className="h-48 animate-pulse rounded-xl bg-slate-100" />;
  if (trend.points.length < 2) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
        {trend.points.length === 0
          ? "No results for this test"
          : "Only one result so far — a trend needs at least two"}
      </p>
    );
  }

  const last = trend.points.at(-1);
  const data = trend.points.map((p) => ({ ...p, label: fmtDate(p.date) }));
  const { refLow, refHigh } = last;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <p className="font-bold text-slate-700">
          {trend.testName} <span className="font-medium text-slate-500">({trend.unit || "no unit"})</span>
        </p>
        <span className="flex items-center gap-2 text-slate-500">
          Latest: <b className="text-slate-800">{last.value}</b> <FlagBadge flag={last.flag} />
        </span>
      </div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis
              tick={{ fontSize: 10 }}
              domain={[
                (min) => Math.floor(Math.min(min, refLow ?? min)),
                (max) => Math.ceil(Math.max(max, refHigh ?? max)),
              ]}
            />
            {refLow != null && refHigh != null && (
              <ReferenceArea y1={refLow} y2={refHigh} fill="#10b981" fillOpacity={0.1} />
            )}
            <Tooltip formatter={(value) => [`${value} ${trend.unit}`, trend.testName]} />
            <Line type="monotone" dataKey="value" stroke="#2563eb" strokeWidth={2} dot={<Dot />} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {refLow != null || refHigh != null ? (
        <p className="text-[11px] text-slate-500">
          Shaded band = reference range ({refLow ?? "−∞"} – {refHigh ?? "∞"} {trend.unit}). Red points are abnormal.
        </p>
      ) : null}
    </div>
  );
}
