// Suggested next steps per condition and risk category. They are prompts for the clinician,
// drawn from common guideline advice, not orders.
const INTERVENTIONS = {
  diabetes: {
    low: ["Maintain a healthy weight and 150 minutes of activity a week", "Repeat fasting glucose or HbA1c every 1-3 years"],
    medium: [
      "Lifestyle programme: dietary counselling and 150 minutes of activity a week, aiming for 5-7% weight loss",
      "Confirm with HbA1c or a fasting glucose if not measured in the last 3 months",
      "Repeat HbA1c and fasting glucose every 6 months",
      "Consider metformin for prediabetes with BMI of 35 or more, age under 60, or prior gestational diabetes",
    ],
    high: [
      "Confirm the diagnosis with a repeat HbA1c or fasting glucose on a separate day",
      "Start diabetes education and dietary review; consider first-line therapy per local guideline",
      "Screen for complications: eyes, feet, urine albumin and kidney function",
      "Review blood pressure and lipids; aim for BP under 130/80 mmHg",
    ],
  },
  heart: {
    low: ["Keep up routine cardiovascular risk-factor checks (BP, lipids, glucose, smoking)"],
    medium: [
      "Review modifiable risk factors: blood pressure, lipids, glucose, smoking, weight",
      "Discuss lifestyle change: Mediterranean-style diet, regular aerobic exercise, no tobacco",
      "Consider a resting ECG and a 10-year cardiovascular risk estimate to guide statin therapy",
    ],
    high: [
      "Arrange an ECG and clinical assessment for ischaemic heart disease; urgent review if chest pain is exertional or at rest",
      "Consider cardiology referral and stress testing",
      "Treat modifiable factors now: BP, lipids (statin), glucose, smoking cessation",
      "Discuss antiplatelet therapy only after a formal cardiovascular risk assessment",
    ],
  },
  kidney: {
    low: ["Routine annual creatinine and eGFR if diabetic or hypertensive"],
    medium: [
      "Repeat creatinine and eGFR in 3 months, and add a urine albumin-to-creatinine ratio",
      "Keep blood pressure under 130/80 mmHg",
      "Avoid nephrotoxic drugs (NSAIDs, contrast) where possible and review renal dosing of current medicines",
    ],
    high: [
      "Confirm with a repeat eGFR and urine albumin-to-creatinine ratio; check haemoglobin, calcium, phosphate and potassium",
      "Refer to nephrology, especially if eGFR is under 45 mL/min or falling",
      "Review all medicines for renal dosing and avoid NSAIDs",
      "Strict blood pressure and glucose control; dietary protein and salt advice",
    ],
  },
  hypertension: {
    low: ["Recheck blood pressure at least every 1-2 years"],
    medium: [
      "Lifestyle: DASH-style diet, sodium under 2.3 g/day, weight reduction if BMI is over 25, regular aerobic exercise",
      "Recheck within 3-6 months; confirm with repeated or home readings",
    ],
    high: [
      "Confirm with repeated readings on separate visits or home/ambulatory monitoring",
      "Start or intensify treatment per guideline, with lifestyle measures alongside",
      "Check kidney function, electrolytes, lipids, glucose and an ECG to look for target-organ damage",
      "Same-day assessment if 180/120 mmHg or above, especially with symptoms",
    ],
  },
  dyslipidaemia: {
    low: ["Repeat a lipid profile every 4-6 years, or sooner with other risk factors"],
    medium: [
      "Mediterranean-style diet: more fibre and omega-3, less saturated fat and refined sugar",
      "Repeat the lipid profile in 3 months after dietary change",
      "Estimate 10-year cardiovascular risk to decide on statin therapy",
    ],
    high: [
      "Consider statin therapy based on 10-year cardiovascular risk and LDL level",
      "Exclude secondary causes: hypothyroidism, diabetes, kidney and liver disease, medicines",
      "Consider specialist referral if LDL is 190 mg/dL or above, or there is a strong family history",
    ],
  },
};

module.exports = { INTERVENTIONS };
