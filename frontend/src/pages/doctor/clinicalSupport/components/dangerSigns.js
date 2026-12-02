// The danger signs the doctor can tick for the severity assessment. The backend accepts exactly these ids
// (backend/utils/severity.js; a backend test checks the two lists match).
export const DANGER_SIGNS = [
  { id: "bleeding", label: "Bleeding (gums, nose, vomit, stool or urine)" },
  { id: "confusion", label: "Confusion, drowsiness or lethargy" },
  { id: "convulsions", label: "Convulsions" },
  { id: "prostration", label: "Unable to sit or stand without help" },
  { id: "unable_to_drink", label: "Unable to drink or keep fluids down" },
  { id: "severe_abdominal_pain", label: "Severe or worsening abdominal pain" },
  { id: "fluid_or_liver", label: "Fluid in chest/abdomen or tender enlarged liver" },
  { id: "previous_tb", label: "Previous TB treatment or drug-resistant TB contact" },
  { id: "pregnant", label: "Pregnant" },
  { id: "urinary_catheter", label: "Urinary catheter" },
];
