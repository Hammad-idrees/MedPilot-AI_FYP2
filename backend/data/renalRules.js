// Structured renal dosing rules, keyed by lowercase drug name, evaluated against creatinine
// clearance (mL/min). They complement the free-text notes in DOSE_GUIDE.
//   avoidBelow   - do not prescribe under this clearance (critical)
//   reduceBelow  - dose reduction or interval extension advised under this clearance (warning)
//   dailyMaxMg   - [{ below, max }] cap on total daily dose while clearance is under `below`
const RENAL_RULES = {
  metformin: {
    avoidBelow: 30,
    dailyMaxMg: [{ below: 45, max: 1000 }],
    note: "Contraindicated below 30 mL/min (lactic acidosis); maximum 1000 mg/day at 30-44 mL/min.",
  },
  spironolactone: { avoidBelow: 30, note: "Avoid below 30 mL/min: serious hyperkalaemia risk." },
  ibuprofen: { avoidBelow: 30, note: "Avoid below 30 mL/min: NSAIDs can precipitate acute kidney injury." },
  diclofenac: { avoidBelow: 30, note: "Avoid below 30 mL/min: NSAIDs can precipitate acute kidney injury." },
  naproxen: { avoidBelow: 30, note: "Avoid below 30 mL/min: NSAIDs can precipitate acute kidney injury." },
  nitrofurantoin: { avoidBelow: 30, note: "Avoid below 30 mL/min: ineffective in urine and risks neuropathy." },
  trimethoprim: { avoidBelow: 15, reduceBelow: 30, note: "Halve the dose at 15-29 mL/min; avoid below 15 mL/min." },
  lisinopril: { reduceBelow: 30, note: "Start at the lowest dose below 30 mL/min and monitor potassium and creatinine." },
  enalapril: { reduceBelow: 30, note: "Reduce the starting dose below 30 mL/min and monitor potassium." },
  ramipril: { reduceBelow: 30, note: "Halve the dose below 30 mL/min." },
  bisoprolol: { reduceBelow: 30, note: "Reduce the dose below 30 mL/min." },
  atenolol: { reduceBelow: 35, note: "Reduce the dose below 35 mL/min." },
  amoxicillin: { reduceBelow: 30, note: "Reduce the dose or extend the interval below 30 mL/min." },
  ciprofloxacin: { reduceBelow: 30, note: "Halve the dose or double the interval below 30 mL/min." },
  clarithromycin: { reduceBelow: 30, note: "Reduce the dose below 30 mL/min." },
  fluconazole: { reduceBelow: 50, note: "Reduce the dose by 50% below 50 mL/min." },
  allopurinol: { reduceBelow: 50, note: "Reduce the dose: 100 mg/day at 20-50 mL/min, lower again below 20 mL/min." },
  digoxin: { reduceBelow: 60, note: "Reduce the dose and guide it by serum levels." },
  tramadol: { reduceBelow: 30, note: "Reduce the dose and extend the interval below 30 mL/min." },
  morphine: { reduceBelow: 30, note: "Reduce the dose substantially: active metabolites accumulate." },
  ethambutol: { reduceBelow: 30, note: "Give the usual dose three times a week instead of daily below 30 mL/min." },
  pyrazinamide: { reduceBelow: 30, note: "Give the usual dose three times a week instead of daily below 30 mL/min." },
};

// Maximum total daily dose in mg for adults, compared against dose x doses per day.
const DAILY_MAX_MG = {
  metformin: 3000,
  paracetamol: 4000,
  ibuprofen: 2400,
  diclofenac: 150,
  naproxen: 1250,
  tramadol: 400,
  amoxicillin: 3000,
  ciprofloxacin: 1500,
  azithromycin: 500,
  gliclazide: 320,
  glibenclamide: 20,
};

// Drugs whose dosing needs care when the liver is impaired.
const HEPATIC_CAUTION = {
  paracetamol: "Limit to 2 g/day in liver disease.",
  atorvastatin: "Hepatic monitoring is recommended; avoid in active liver disease.",
  simvastatin: "Avoid in active liver disease.",
  methotrexate: "Avoid in hepatic impairment.",
  fluconazole: "Hepatotoxic; use with caution and monitor liver function.",
  rifampicin: "Hepatotoxic; use with caution and monitor liver function.",
  isoniazid: "Hepatotoxic; monitor liver function and stop if ALT rises above 3 times normal with symptoms (5 times without).",
  pyrazinamide: "The most hepatotoxic first-line TB drug; avoid in significant liver disease.",
  metronidazole: "Reduce the dose in severe hepatic impairment.",
  valsartan: "Reduce the dose in hepatic impairment.",
  amlodipine: "Start at a low dose in hepatic impairment.",
};

module.exports = { RENAL_RULES, HEPATIC_CAUTION, DAILY_MAX_MG };
