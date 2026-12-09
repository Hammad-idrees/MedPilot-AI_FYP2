// Turns the data MedPilot already holds for one patient into a short, ranked list of things the doctor should know.
// Pure rules, no model: the voice assistant only reads this out. Nothing here is a diagnosis, and a missing record is
// reported as "not recorded", never guessed.

const RANK = { critical: 0, warning: 1, info: 2 };

const when = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
};
const daysSince = (iso, now) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor((now - t) / 86_400_000) : null;
};
const newest = (rows, key) => [...(rows || [])].sort((a, b) => Date.parse(b[key]) - Date.parse(a[key]));

function vitalItems(vitals, now) {
  const rows = newest(vitals, "recordedAt");
  if (!rows.length) return [{ level: "info", source: "vitals", text: "No vital signs are recorded." }];
  const [latest, previous] = rows;
  const items = [];
  const age = daysSince(latest.recordedAt, now);
  const { systolicBp: sbp, diastolicBp: dbp, temperatureC: temp, heartRate: hr, spo2 } = latest;

  if (sbp != null && (sbp >= 180 || sbp <= 90)) items.push({ level: "critical", source: "vitals", text: `Blood pressure ${sbp}/${dbp ?? "?"} is outside the safe range.` });
  else if (sbp != null && (sbp >= 140 || (dbp != null && dbp >= 90))) items.push({ level: "warning", source: "vitals", text: `Blood pressure is raised: ${sbp}/${dbp ?? "?"}.` });
  if (temp != null && temp >= 38) items.push({ level: "warning", source: "vitals", text: `Temperature is ${temp} °C.` });
  if (spo2 != null && spo2 < 92) items.push({ level: "critical", source: "vitals", text: `Oxygen saturation is low: ${spo2}%.` });
  if (hr != null && (hr > 120 || hr < 45)) items.push({ level: "warning", source: "vitals", text: `Heart rate is ${hr}.` });
  if (previous && sbp != null && previous.systolicBp != null && Math.abs(sbp - previous.systolicBp) >= 20) {
    items.push({ level: "warning", source: "vitals", text: `Systolic pressure ${sbp > previous.systolicBp ? "rose" : "fell"} from ${previous.systolicBp} to ${sbp} since the last reading.` });
  }
  if (age != null && age > 30) items.push({ level: "info", source: "vitals", text: `The last vital signs are ${age} days old.` });
  return items;
}

function labItems(interpretation, overview) {
  const items = [];
  for (const p of interpretation?.patterns || []) {
    if (p.onlyOlderResults) continue; // an old pattern is context, not today's problem
    const urgent = String(p.urgency || "").toLowerCase() === "urgent";
    items.push({ level: urgent ? "critical" : "warning", source: "labs", text: `${p.title}${urgent ? " (urgent)" : ""}.` });
  }
  const covered = (interpretation?.otherAbnormal || []).filter((r) => !r.stale);
  for (const r of covered.slice(0, 4)) items.push({ level: "warning", source: "labs", text: `${r.testName} is ${r.flag ? String(r.flag).toLowerCase() : "abnormal"}: ${r.value} ${r.unit || ""}`.trim() + "." });
  if (!(overview?.labReports || []).length) items.push({ level: "info", source: "labs", text: "No lab reports are recorded." });
  else if (interpretation && interpretation.reviewStatus && interpretation.reviewStatus.reviewed === false && interpretation.abnormalCount > 0) {
    items.push({ level: "info", source: "labs", text: "These lab results have not been reviewed yet." });
  }
  return items;
}

function alertItems(alerts) {
  return (alerts || []).map((a) => ({
    level: String(a.severity).toUpperCase() === "CRITICAL" ? "critical" : String(a.severity).toUpperCase() === "WARNING" ? "warning" : "info",
    source: "alerts",
    text: a.message, // shown on the card; the assistant gets only the count and level
    private: true,
  }));
}

function followUpItems(followUps) {
  return (followUps || []).filter((f) => f.overdue).map((f) => ({ level: "warning", source: "follow-ups", text: `A follow-up is overdue (due ${when(f.dueDate) || "earlier"}).`, private: false }));
}

/**
 * @param {{overview, interpretation, alerts, followUps, triage}} data  everything is optional; what is missing is reported
 * @returns {{items, counts, lastVisit, sections}} items are ranked most serious first
 */
export function buildBriefing({ overview, interpretation, alerts, followUps, triage, now = Date.now() }) {
  const items = [
    ...alertItems(alerts),
    ...labItems(interpretation, overview),
    ...vitalItems(overview?.vitals, now),
    ...followUpItems(followUps),
  ];
  for (const c of triage?.components || []) {
    if (c.points > 0) items.push({ level: "info", source: "priority", text: `On today's list because: ${c.label}.` });
  }
  items.sort((a, b) => RANK[a.level] - RANK[b.level]);

  const visit = newest(overview?.visits, "visitDate")[0] || newest(overview?.visits, "createdAt")[0];
  const counts = { critical: 0, warning: 0, info: 0 };
  items.forEach((i) => (counts[i.level] += 1));
  return {
    items,
    counts,
    lastVisit: visit ? when(visit.visitDate || visit.createdAt) : null,
    latestVitals: newest(overview?.vitals, "recordedAt")[0] || null,
    latestLabDate: when(newest(overview?.labReports, "reportDate")[0]?.reportDate),
  };
}

/** What the model hears: levels and text, never the free text of an alert (it can name the patient). */
export function forModel(briefing) {
  return {
    counts: briefing.counts,
    lastVisit: briefing.lastVisit || "not recorded",
    items: briefing.items.slice(0, 8).map((i) => ({ level: i.level, source: i.source, text: i.private ? `An open ${i.level} alert.` : i.text })),
    note: "Ranked by the app's rules, from the patient's stored record. Not a diagnosis. Say only these items; anything not listed is not recorded.",
  };
}
