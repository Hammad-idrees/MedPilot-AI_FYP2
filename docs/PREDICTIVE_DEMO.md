# Predictive analytics demonstration data

The main demo seed (`docs/DEMO_GUIDE.md`, `npm run db:seed-demo`) creates the demo accounts and a set of fictional patients. Those patients have one or two
results each, which is not enough to show trends, care gaps, published scores or the medication panel. This second, optional seed adds five more fictional
patients with a risk profile, a urine albumin result and 12 to 24 months of creatinine, HbA1c and blood pressure.

Nothing here is real. Names, CNICs and phone numbers are invented, and the CNIC prefix `99998` can never belong to a real person.

## Running it

1. Seed the main demo first (it creates the demo doctor and receptionist and the lab reference ranges):
   `cd backend && npm run db:seed-demo`
2. Add the predictive demo patients: `npm run db:seed-predictive-demo`
3. Sign in as the demo doctor (`doctor@demo.medpilot.local`) and open **Predictive analytics**.

Running step 2 again changes nothing: each patient is found by its demo CNIC, and each part of a record (risk profile, lab reports, vitals, prescription)
is added only if that patient has none of that part. A run interrupted between two parts is finished by the next one; a part interrupted half way is left as it is,
so use `--remove` and run it again. `node scripts/seedPredictiveDemo.js --remove` deletes
only these five patients (their records go with them); `npm run db:seed-demo -- --reset` also removes them, because they are registered under the demo receptionist.

The script refuses to run when `NODE_ENV=production`, and it needs the same environment as the API (`DATABASE_URL`, `DATA_ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`).
Run the risk model service (`RISK_ENGINE_URL`) if you want scores and the "What would sharpen this?" panel to show re-scored ranges; without it the screens
say the model service is unavailable and the guideline, published-score, trend, care-gap and medication views still work.

## The patients

| Patient | What it shows |
|---|---|
| Zainab Malik (born 1962, F) | **Declining kidney function.** Creatinine rises over two years, so eGFR falls from about 58 to 39 (a falling trend that may reach 30 within roughly a year). On metformin and lisinopril, with a raised potassium: the medication panel shows the clearance trend towards the metformin limit and the potassium flag. UACR 85 mg/g and known diabetes, so KFRE and IDRS can be calculated. |
| Tariq Hussain (born 1970, M) | **Worsening HbA1c.** 6.4% rising to 8.7% over 18 months. On gliclazide (HbA1c above goal flag) and empagliflozin, which is not in the drug database, so it appears under "Not checked". Smoker, high waist, both parents with diabetes. |
| Nasreen Akhtar (born 1975, F) | **Stable control.** HbA1c about 6.6%, stable kidney function, blood pressure normal, every check on time. No care gap and no adverse trend. |
| Imtiaz Baig (born 1968, M) | **Overdue care gaps.** HbA1c 15 months old, no UACR or lipid result, kidney function check over a year old, and the last two blood pressures at or above 140/90 while on amlodipine. |
| Rubina Shah (born 1980, F) | **Sparse record.** Only a creatinine and one blood pressure. Shows what "What would sharpen this?" asks for. |

## What it deliberately does not create

No risk assessments, no outcomes, no recalibrations and no performance numbers. The "How well is this model doing here?" panel, the clinic overview's
model headline and the administrator's local calibration section therefore say **"Not enough data yet"**, which is the true state of a new installation. Run an
assessment on a patient to create a real assessment; performance appears only when enough patients have a later structured result.

## Where to look for each feature

- **Trends** (patient view, Data input step): Zainab and Tariq.
- **Care gaps**: Imtiaz (many overdue), Nasreen (none).
- **Published scores**: run an assessment for Zainab or Tariq (profile filled in).
- **What would sharpen this?** (collapsed panel, opens on request): Rubina, or any patient with missing inputs.
- **Medication review flags**: Zainab, Tariq and Imtiaz.
- **Clinic overview** (doctor: toggle at the top of the page; administrator: sidebar "Clinic overview"): the administrator view hides any group of fewer than 5
  patients, so with this few patients most cells will read "hidden". That is the privacy rule working, not a fault. The doctor view shows every figure.
