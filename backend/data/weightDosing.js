// Weight-based daily dose ranges, in mg per kg of body weight per day, for ADULTS only.
//
// Only drugs whose per-kg dose is already written in their dose note in drugDatabase.js are listed here: the figures are
// those notes, split into a range, not new clinical data. They were added with the project's tuberculosis and malaria
// guidelines and have not been reviewed by a clinician. A drug is added only with a written source; the checks are in
// utils/dosing.js and are tested in tests/dosingAgeWeight.test.js.
//
// Children are not covered: their per-kg doses differ from the adult ones (and from drug to drug), so the adult range must
// never be applied to a patient under ADULT_FROM_YEARS. For such a patient the dose check says it could not check the dose.
const ADULT_FROM_YEARS = 18;

const TB_NOTE = "the dose note for this drug in data/drugDatabase.js (added with the tuberculosis guideline; not reviewed by a clinician)";

const WEIGHT_DOSE = {
  rifampicin: { min: 8, max: 12, source: `Adult daily dose of 10 mg/kg (range 8 to 12): ${TB_NOTE}.` },
  isoniazid: { min: 4, max: 6, source: `Adult daily dose of 5 mg/kg (range 4 to 6): ${TB_NOTE}.` },
  pyrazinamide: { min: 20, max: 30, source: `Adult daily dose of 25 mg/kg (range 20 to 30): ${TB_NOTE}.` },
  ethambutol: { min: 15, max: 20, source: `Adult daily dose of 15 mg/kg (range 15 to 20): ${TB_NOTE}.` },
  primaquine: {
    min: 0.25,
    max: 0.5,
    source: "Adult daily dose of 0.25 mg/kg, or 0.5 mg/kg where vivax relapse is common: the dose note for this drug in data/drugDatabase.js (added with the malaria guideline; not reviewed by a clinician).",
  },
};

module.exports = { WEIGHT_DOSE, ADULT_FROM_YEARS };
