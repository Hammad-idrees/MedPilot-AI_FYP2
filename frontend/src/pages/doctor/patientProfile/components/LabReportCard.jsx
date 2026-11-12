import { useMemo, useState } from "react";
import {
  ArrowDown, ArrowUp, Building2, CalendarDays, ChevronDown, ChevronUp,
  CircleCheck, ExternalLink, FlaskConical, Gauge, LoaderCircle, ShieldCheck, Stethoscope,
} from "lucide-react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { fetchLabReportFile } from "../../../../features/labReports/services/labReportsService";

const STATUS_STYLE = {
  high:    { label: "High",     pill: "bg-red-50 text-red-700 ring-red-200",         value: "text-red-700",     marker: "bg-red-500",     row: "bg-red-50/40" },
  low:     { label: "Low",      pill: "bg-amber-50 text-amber-700 ring-amber-200",   value: "text-amber-700",   marker: "bg-amber-500",   row: "bg-amber-50/40" },
  normal:  { label: "Normal",   pill: "bg-emerald-50 text-emerald-700 ring-emerald-200", value: "text-slate-900", marker: "bg-emerald-500", row: "" },
  unknown: { label: "No range", pill: "bg-slate-100 text-slate-500 ring-slate-200",  value: "text-slate-900",   marker: "bg-slate-400",   row: "" },
};

function styleFor(status) {
  return STATUS_STYLE[status] || STATUS_STYLE.unknown;
}

function fmtDate(dateStr) {
  if (!dateStr) return null;
  return new Date(dateStr).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function StatusPill({ status }) {
  const s = styleFor(status);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${s.pill}`}>
      {status === "high" && <ArrowUp size={10} strokeWidth={3} />}
      {status === "low" && <ArrowDown size={10} strokeWidth={3} />}
      {s.label}
    </span>
  );
}

// Reference band (green) on a track, with a marker where the value falls.
function RangeBar({ value, low, high, status }) {
  if (value == null || (low == null && high == null)) {
    return <div className="h-1.5 w-full rounded-full bg-slate-100" />;
  }

  let min;
  let max;
  if (low != null && high != null) {
    const span = high - low || Math.abs(high) || 1;
    min = low - span * 0.5;
    max = high + span * 0.5;
  } else if (high != null) {
    min = 0;
    max = high * 1.6 || 1;
  } else {
    min = 0;
    max = low * 2 || 1;
  }
  min = Math.min(min, value);
  max = Math.max(max, value);
  const pct = (v) => ((v - min) / (max - min || 1)) * 100;

  const bandLeft = pct(low ?? min);
  const bandRight = pct(high ?? max);
  const marker = Math.min(97, Math.max(3, pct(value)));

  return (
    <div className="relative h-1.5 w-full rounded-full bg-slate-100" title={`Reference ${low ?? "—"} to ${high ?? "—"}`}>
      <div
        className="absolute inset-y-0 rounded-full bg-emerald-200"
        style={{ left: `${bandLeft}%`, width: `${Math.max(2, bandRight - bandLeft)}%` }}
      />
      <div
        className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white shadow ${styleFor(status).marker}`}
        style={{ left: `${marker}%` }}
      />
    </div>
  );
}

function MetaItem({ icon, label, value }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
      <span className="text-slate-500">{icon}</span>
      <div className="min-w-0">
        <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</p>
        <p className="truncate text-xs font-semibold text-slate-700">{value || "—"}</p>
      </div>
    </div>
  );
}

export function LabReportCard({ report }) {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [abnormalOnly, setAbnormalOnly] = useState(false);
  const [opening, setOpening] = useState(false);
  const [fileError, setFileError] = useState(null);

  const counts = useMemo(() => {
    const c = { high: 0, low: 0, normal: 0, unknown: 0 };
    report.rows.forEach((r) => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [report.rows]);

  const abnormal = counts.high + counts.low;
  const visibleRows = abnormalOnly ? report.rows.filter((r) => r.status === "high" || r.status === "low") : report.rows;
  const { metadata } = report;

  const openOriginal = async () => {
    // Open the tab synchronously so the popup blocker allows it, then point it at the file.
    const win = window.open("", "_blank");
    if (!win) {
      setFileError("Your browser blocked the new tab. Allow pop-ups for this site and try again.");
      return;
    }
    setOpening(true);
    setFileError(null);
    try {
      const blob = await fetchLabReportFile(token, report.id);
      const url = URL.createObjectURL(blob);
      win.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      win.close();
      setFileError(e?.message || "Could not open the original report");
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50/60"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-600">
            <FlaskConical size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">{metadata.reportType || "Laboratory Report"}</p>
            <p className="truncate text-xs text-slate-500">
              {[metadata.labName, metadata.labDate].filter(Boolean).join(" · ") || "Lab details not available"}
            </p>
            <p className="flex items-center gap-1 text-[11px] text-slate-500">
              <ShieldCheck size={11} className="text-teal-500" />
              Verified {fmtDate(report.verifiedAt) || ""} · {report.rows.length} test{report.rows.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {counts.high > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 ring-1 ring-red-200">
              <ArrowUp size={11} strokeWidth={3} /> {counts.high} High
            </span>
          )}
          {counts.low > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-amber-200">
              <ArrowDown size={11} strokeWidth={3} /> {counts.low} Low
            </span>
          )}
          {abnormal === 0 && report.rows.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              <CircleCheck size={11} /> All in range
            </span>
          )}
          {open ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
        </div>
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-100 px-5 py-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <MetaItem icon={<Building2 size={14} />} label="Laboratory" value={metadata.labName} />
            <MetaItem icon={<CalendarDays size={14} />} label="Report date" value={metadata.labDate} />
            <MetaItem icon={<Stethoscope size={14} />} label="Referred by" value={metadata.referringPhysician} />
            <MetaItem
              icon={<Gauge size={14} />}
              label="OCR confidence"
              value={report.confidence != null ? `${Math.round(report.confidence)}%` : null}
            />
          </div>

          {abnormal > 0 && (
            <div className="rounded-xl border border-red-100 bg-linear-to-r from-red-50 to-amber-50/60 px-4 py-3">
              <p className="mb-2 text-[9px] font-bold uppercase tracking-widest text-red-400">Flagged results</p>
              <div className="flex flex-wrap gap-1.5">
                {report.rows
                  .filter((r) => r.status === "high" || r.status === "low")
                  .map((r) => (
                    <span
                      key={r.id}
                      className={`inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold ring-1 ${r.status === "high" ? "text-red-700 ring-red-200" : "text-amber-700 ring-amber-200"}`}
                    >
                      {r.status === "high" ? <ArrowUp size={11} strokeWidth={3} /> : <ArrowDown size={11} strokeWidth={3} />}
                      {r.testName}
                      <span className="font-bold">{r.value}</span>
                      {r.unit && <span className="font-normal text-slate-500">{r.unit}</span>}
                    </span>
                  ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              {[
                { id: false, label: `All (${report.rows.length})` },
                { id: true, label: `Abnormal (${abnormal})` },
              ].map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  onClick={() => setAbnormalOnly(opt.id)}
                  className={[
                    "rounded-md px-3 py-1 transition-all",
                    abnormalOnly === opt.id ? "bg-white text-teal-700 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-700",
                  ].join(" ")}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={openOriginal}
              disabled={opening}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-700 transition-colors hover:bg-teal-100 disabled:opacity-60"
            >
              {opening ? <LoaderCircle size={13} className="animate-spin" /> : <ExternalLink size={13} />}
              View original report
            </button>
          </div>
          {fileError && <p className="text-xs font-semibold text-red-600">{fileError}</p>}

          <div className="overflow-hidden rounded-xl border border-slate-100">
            <div className="hidden grid-cols-12 gap-3 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 md:grid">
              <span className="col-span-4">Test</span>
              <span className="col-span-2">Result</span>
              <span className="col-span-4">Reference range</span>
              <span className="col-span-2 text-right">Status</span>
            </div>

            {visibleRows.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">No results to show.</p>
            ) : (
              <ul className="divide-y divide-slate-50">
                {visibleRows.map((r) => {
                  const s = styleFor(r.status);
                  return (
                    <li key={r.id} className={`grid grid-cols-12 items-center gap-x-3 gap-y-1.5 px-4 py-3 ${s.row}`}>
                      <span className="col-span-8 text-sm font-semibold text-slate-800 md:col-span-4">{r.testName}</span>
                      <span className={`col-span-4 text-right text-sm font-bold tabular-nums md:col-span-2 md:text-left ${s.value}`}>
                        {r.value}
                        {r.unit && <span className="ml-1 text-[11px] font-medium text-slate-500">{r.unit}</span>}
                      </span>
                      <div className="col-span-9 md:col-span-4">
                        <RangeBar value={r.numericValue} low={r.refLow} high={r.refHigh} status={r.status} />
                        <p className="mt-1 text-[10px] text-slate-500">{r.referenceRange || "No reference range"}</p>
                      </div>
                      <span className="col-span-3 text-right md:col-span-2">
                        <StatusPill status={r.status} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <p className="text-[11px] text-slate-500">
            Digitized from an uploaded report and verified by reception staff. Confirm critical values against the original.
          </p>
        </div>
      )}
    </div>
  );
}
