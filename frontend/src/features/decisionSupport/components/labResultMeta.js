import { ArrowDown, ArrowUp, CalendarDays, Clock, Siren } from "lucide-react";

// Shared values for showing lab results: priority, status, date and number formatting.

export const PRIORITY = {
  urgent: { label: "Review today", icon: Siren, chip: "bg-rose-600 text-white", rail: "bg-rose-500" },
  soon: { label: "Review within days", icon: Clock, chip: "bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-200", rail: "bg-amber-400" },
  routine: { label: "Routine review", icon: CalendarDays, chip: "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200", rail: "bg-slate-300" },
};

export const STATUS = {
  CRITICAL_LOW: { label: "Critically low", icon: ArrowDown, cls: "bg-rose-600 text-white", dot: "bg-rose-600" },
  CRITICAL_HIGH: { label: "Critically high", icon: ArrowUp, cls: "bg-rose-600 text-white", dot: "bg-rose-600" },
  LOW: { label: "Low", icon: ArrowDown, cls: "bg-amber-100 text-amber-800", dot: "bg-amber-500" },
  HIGH: { label: "High", icon: ArrowUp, cls: "bg-amber-100 text-amber-800", dot: "bg-amber-500" },
  NORMAL: { label: "Normal", icon: null, cls: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
};

export const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function rangeText(f) {
  const lo = num(f.refLow);
  const hi = num(f.refHigh);
  if (lo !== null && hi !== null) return `Normal ${lo}–${hi} ${f.unit || ""}`;
  if (hi !== null) return `Normal below ${hi} ${f.unit || ""}`;
  if (lo !== null) return `Normal above ${lo} ${f.unit || ""}`;
  return null;
}
