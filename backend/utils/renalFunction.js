const STALE_AFTER_DAYS = 90;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Cockcroft-Gault creatinine clearance (mL/min). Inputs: age in years, weight in kg,
// serum creatinine in mg/dL. The 0.85 female factor is applied to every non-male patient,
// which errs towards the lower (safer) clearance.
function cockcroftGault({ ageYears, weightKg, creatinineMgDl, gender }) {
  const valid =
    Number.isFinite(ageYears) &&
    ageYears >= 18 &&
    Number.isFinite(weightKg) &&
    weightKg > 0 &&
    Number.isFinite(creatinineMgDl) &&
    creatinineMgDl > 0;
  if (!valid) return null;

  const factor = gender === "MALE" ? 1 : 0.85;
  const crcl = (((140 - ageYears) * weightKg) / (72 * creatinineMgDl)) * factor;
  return Math.max(0, Math.round(crcl * 10) / 10);
}

// Picks the renal function to dose against. A clinician-entered value wins over one
// derived from a lab, because the doctor may know something the record does not; the lab
// value is still reported so a large difference can be questioned.
function resolveRenalFunction({ manualCrcl, latestCreatinine, patient, now = new Date() }) {
  const labCrcl = latestCreatinine
    ? cockcroftGault({
        ageYears: patient.ageYears,
        weightKg: patient.weightKg,
        creatinineMgDl: latestCreatinine.value,
        gender: patient.gender,
      })
    : null;
  const ageDays = latestCreatinine ? (now - new Date(latestCreatinine.date)) / MS_PER_DAY : 0;
  const lab = {
    creatinineMgDl: latestCreatinine?.value ?? null,
    asOf: latestCreatinine?.date ?? null,
    stale: ageDays > STALE_AFTER_DAYS,
    labCrcl,
  };

  if (Number.isFinite(manualCrcl)) return { crcl: manualCrcl, source: "manual", ...lab };
  if (labCrcl == null) return { crcl: null, source: "unavailable", ...lab };
  return { crcl: labCrcl, source: "lab", ...lab };
}

module.exports = { cockcroftGault, resolveRenalFunction, STALE_AFTER_DAYS };
