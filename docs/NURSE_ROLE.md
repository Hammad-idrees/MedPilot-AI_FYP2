# Nurse role

A nurse is a staff account that does the data-gathering part of the predictive workflow for the patients of the doctors it is linked to: it records vitals, enters lab results, fills in the risk profile and runs risk assessments. It cannot diagnose, prescribe or register patients.

**Status:** implemented, with 37 backend integration tests and 21 frontend tests, and checked once in a browser against a local database (sign-in, patient list, recording vitals, saving a risk profile, running an assessment, being turned away from doctor pages). It has not been run with the AI risk engine started, so the browser check used the "model not available" path of the assessment.

## Which patients a nurse can open

Only the patients whose assigned doctor is one of the doctors the nurse is linked to (`NurseDoctorLink`). A nurse with no link sees nobody. The link is checked on every request, and it only counts while the account's role is still `NURSE`, so changing the role removes the access even if a link row is left behind. Removing a link removes access at once.

The nurse's patient list (`GET /api/patients/nurse`) holds name, age, sex, height, weight and the doctor. It does not include phone number, national ID, allergies, medications or diagnoses.

## What a nurse can do

| Action | Endpoint |
|---|---|
| Record vitals | `POST /api/clinical-data/vitals` |
| Enter lab results | `POST /api/clinical-data/labs`, `GET /api/clinical-data/reference-ranges` |
| See the vitals and lab lists already recorded | `GET /api/clinical-data/patient/:id/vitals`, `…/labs`, `…/labs/trend` |
| Read and edit the risk profile | `GET`/`PUT /api/predictive/patients/:id/profile` |
| Run a risk assessment, read its inputs, history and published scores, trajectories and care gaps | `POST …/assess`, `GET …/inputs`, `…/history`, `…/published-scores`, `…/trajectories`, `…/care-gaps` |

## What stays with the doctor

Cohort and triage lists, model cards, next-best-test, medication risks, what-if, creating follow-ups, the clinical overview, visits and consultation notes, diagnosis, prescriptions, treatment plans and X-ray analysis. Registering, assigning and deleting patients stays with the receptionist. Risk settings and recalibration stay with the administrator.

## Who owns what a nurse does

- Vitals and lab reports record the nurse as author (`recordedById`, `enteredById`).
- The risk profile records the nurse as the last editor (`updatedById`).
- A risk assessment run by a nurse belongs to the **assigned doctor** (`doctorId`), so it appears in the doctor's history and worklist. The nurse is kept in `performedById`; it is null when the doctor ran it.
- A high-risk alert from a nurse's assessment goes to the assigned doctor, not to the nurse.

## Accounts

Only the system administrator creates nurses: `POST /api/auth/admin/create-staff` with `role: "NURSE"` and a non-empty `doctorIds` list of existing doctor accounts (the Create users page has a doctor picker). The administrator changes the doctors later with `PUT /api/admin/users/:id/doctors` (the Edit users page). A nurse who has recorded vitals or lab results cannot be deleted, because those records must keep their author.

The demo seed adds `nurse@demo.medpilot.local`, linked to the demo doctor.

## Not covered

- A nurse cannot be linked to a doctor by the doctor; only the administrator does it.
- There is no ward or team concept: access follows the doctor link only.
- Nurse actions are covered by the existing audit trail of requests; there is no nurse-specific report.
