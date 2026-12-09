# Voice assistant: demo and test steps

Sign in as the demo doctor in **Chrome** (speech recognition is Chrome-only). Click **Talk to MedPilot** (bottom right) and allow the microphone.
If the mic does not hear you, type each request in the **Type a request** box and press Send. The "Voice patient" label above the mic shows who the patient tools act on.

| # | Module | Start on this screen | Say or type | What you should see | Check that |
|---|---|---|---|---|---|
| 1 | Morning round | Doctor dashboard `/dashboard/doctor` | "Who needs me first today?" | **Morning round** card: 3 ranked patients with reasons | The reply names no patient (names appear on the card only) |
| 2 | Open patient | Same card | "Open the first patient" | Patient Profile opens; label "Voice patient: <name>" | The label matches the card |
| 3 | Patient briefing | Patient Profile (after step 2) | "Brief me on this patient" | **Patient briefing** card: critical/warning items first, last visit | Items match the patient's labs and vitals; nothing is written |
| 4 | Medication check | Same, or Medication Safety `/doctor/medication-safety` | "Check ibuprofen 400 mg twice daily" | **Medication safety** card with flags | Try `xyzabc`: it must say it cannot be called safe |
| 5 | Diagnosis | Same, or Clinical Support `/doctor/clinical-support` | "Fever and headache for three days" | **Differential diagnosis** card with ranked items | It is labelled as suggestions, not a diagnosis |
| 6 | Interview | Any doctor page | "Start a chest pain interview" | **Guided interview** card listing the questions | See below |
| 7 | Vitals (writes) | Patient Profile | "Blood pressure 140 over 90, temperature 101 Fahrenheit" | Card shows 140, 90 and 38.3 °C | Nothing is saved until you click **Save**; then "Vital signs saved" |
| 8 | Risk assessment (writes) | Patient Profile | "Assess risk" | Confirm card | It runs only after **Save** |

## Interview (module 6) in detail
1. Say "Start a chest pain interview". The assistant asks the first question aloud.
2. Narrate: "It started suddenly three hours ago, it is still there, feels like pressure and goes to my left arm and jaw." Several answers fill at once.
3. Correct one: "Actually it started five hours ago." The answer changes.
4. Answer what it asks next, or say "skip".
5. Say "Finish the interview". The summary shows the chief complaint, symptoms and any red flags (an emergency flag is read first).
6. Click **Use in the diagnosis form**. The Clinical Support page opens pre-filled.
Other complaints: shortness of breath, fever, abdominal pain, headache, increased thirst and urination, urinary symptoms, low back pain.

## Safety checks to run once
- Select no patient, then say "Check ibuprofen": it must ask you to select a patient and show no card.
- Open a card, then pick a different patient on the Medication Safety page: the old card closes and the label changes.
- Sign in as the receptionist: no **Talk to MedPilot** button.
- Stop the backend key (empty `XAI_API_KEY`) and restart: the page shows "not configured (XAI_API_KEY is not set)".

## Automated checks
```
cd backend  && npx jest tests/voice
cd frontend && npx vitest run src/features/voice
cd e2e      && E2E_DEMO_PASSWORD='<demo password>' npx playwright test voice.spec.js --project=voice
```
Add `E2E_LIVE_CHAT=1` to include the test that calls the real model.
