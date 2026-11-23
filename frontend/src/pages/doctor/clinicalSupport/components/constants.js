// How urgent a diagnosis is. `chip` is the label style, `rail` the coloured left edge of a card.
export const URGENCY_META = {
  emergency: {
    label: "Emergency",
    chip: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200",
    rail: "bg-rose-500",
    dot: "bg-rose-500",
    text: "text-rose-700",
  },
  urgent_review: {
    label: "Urgent review",
    chip: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200",
    rail: "bg-amber-400",
    dot: "bg-amber-500",
    text: "text-amber-700",
  },
  routine: {
    label: "Routine",
    chip: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200",
    rail: "bg-emerald-400",
    dot: "bg-emerald-500",
    text: "text-emerald-700",
  },
};

// Confidence levels from the diagnosis model, shown as High / Medium / Low. The model returns
// "high" | "moderate" | "low"; each has a written definition, which the page shows, instead of a
// percentage the model cannot calibrate. `level` fills the 3-segment meter.
export const LIKELIHOOD_META = {
  high: {
    label: "High",
    level: 3,
    fill: "bg-emerald-500",
    text: "text-emerald-700",
    soft: "bg-emerald-50 ring-emerald-200",
    definition: "Typical picture with a confirming or strongly characteristic result in the case.",
  },
  moderate: {
    label: "Medium",
    level: 2,
    fill: "bg-amber-400",
    text: "text-amber-700",
    soft: "bg-amber-50 ring-amber-200",
    definition: "Fits the picture well, but nothing in the case confirms it yet.",
  },
  low: {
    label: "Low",
    level: 1,
    fill: "bg-slate-400",
    text: "text-slate-600",
    soft: "bg-slate-50 ring-slate-200",
    definition: "Possible and worth excluding, but only weakly supported.",
  },
};

// A probability from the statistical model, as the page writes it. No diagnosis is ever certain, so the
// extremes read ">99%" and "<1%", never "100%" or "0%".
export function formatProbability(p) {
  if (typeof p !== "number" || Number.isNaN(p)) return "–";
  if (p >= 0.995) return ">99%";
  if (p < 0.005) return "<1%";
  return `${Math.round(p * 1000) / 10}%`;
}

export const isModelResult = (support) => support?.source === "statistical-model";

export function calculateAge(dateOfBirth) {
  if (!dateOfBirth) return "";
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1;
  return age >= 0 ? String(age) : "";
}
