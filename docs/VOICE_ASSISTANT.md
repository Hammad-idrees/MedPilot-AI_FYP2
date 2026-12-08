# Voice assistant: handover and test guide

For whoever continues this work (developer or coding agent) on another machine. Branch: `voice-agent-tools`.

## 1. Goal

The project supervisor asked for AI voice that does the app's main work through **tool calls**, without a separate
speech-to-text step. A doctor speaks, the model picks a tool, the app runs it against the existing API, and the model
speaks the result. This is a final-year project with a short deadline: prefer the smallest change that works in a demo.

## 2. Current state

| | |
|---|---|
| Built | Token endpoint, voice session, 5 tools, result and approval cards, Morning Round dashboard card |
| Tested | Automated tests with Gemini **mocked** |
| **Never tested** | A real voice session, the model name `gemini-4-live`, Urdu, reply speed, the screens in a browser, a Docker build |

Last run (first machine): frontend `npm test` 567 passed, `npm run build` succeeded; backend `npm test` 1856 passed,
674 skipped (these include database tests that need `TEST_DATABASE_URL`).

**First job on the new machine: section 5.** The live connection is the biggest unknown.

## 3. How it works

```
Browser mic ──audio──> Gemini Live ──tool call──> frontend/src/features/voice/tools/registry.js
     <──spoken reply──        <──short result──          └──> existing Express API (doctor's login)
```

- The browser asks `POST /api/voice/token` (doctors only) for a single-use token. `GEMINI_API_KEY` stays on the server.
- The token locks the model, the system instruction and the tool list, all defined in
  `backend/services/voiceTokenService.js`. The handlers are in the frontend `registry.js`. **Change both together.**

| Tool | What it does | Existing API | Writes data? |
|---|---|---|---|
| `morning_round` + `open_priority_patient` | Top 3 patients by priority score, then opens one | `GET /api/predictive/cohort/triage` | No |
| `check_medication` | Drug safety rules for the patient | `POST /api/medication-safety/check` | No |
| `run_diagnosis` | Diagnosis model | `POST /api/clinical-support/diagnosis` | No |
| `record_vitals` | Prepares vital signs | `POST /api/clinical-data/vitals` | Only on **Save** |
| `assess_risk` | Prepares a risk assessment | `POST /api/predictive/patients/:id/assess` | Only on **Save** |

Rules to keep:
- Nothing is written without the doctor's click.
- Tool results sent to the model carry no patient names. What the doctor says aloud does reach Google.
- Patient tools act on the **voice patient** (label above the mic), set by "open the first one", by the list's Open
  button, or by selecting a patient on the Patient Profile page. Changing it closes any open card.
- An unrecognised drug is never reported as safe.
- The priority score (`backend/utils/triage.js`) orders a worklist. It is not a probability or a diagnosis.

Main files: `frontend/src/features/voice/` (hook, provider, cards, tools, tests),
`frontend/public/voice-capture-worklet.js`, `frontend/src/pages/doctor/dashboard/components/DoctorMorningRoundCard.jsx`,
`backend/{routes,controllers,services}/voice*`, `backend/tests/voiceToken.test.js`, and the `connect-src` entry in
`frontend/nginx.conf` (without it Docker blocks the voice connection).

## 4. Set up the new machine

Full instructions: [RUN_LOCALLY.md](RUN_LOCALLY.md). The native route is the easier one here, because the predictive
demo seed refuses to run in production mode (which Docker uses). Needs Node 22+, PostgreSQL 14+, Python 3.11+, Chrome,
a microphone and internet.

```bash
git clone https://github.com/Hammad-idrees/MedPilot-AI_FYP2.git
cd MedPilot-AI_FYP2
git switch voice-agent-tools

# terminal 1: API
cd backend
cp .env.example .env        # fill the required values, see below
npm install
npx prisma migrate deploy
npm run db:seed-demo        # prints the demo password once: note it
npm run db:seed-predictive-demo
npm run dev                 # http://localhost:5000

# terminal 2: model service (needed for diagnosis and risk)
cd ai-engine
pip install -r requirements.txt
python training/train.py
python training/train_diagnosis.py
uvicorn app:app --port 8000

# terminal 3: web app
cd frontend
cp .env.example .env
npm install
npm run dev                 # http://localhost:5173
```

In `backend/.env`:
- Required: `DATABASE_URL`, `JWT_SECRET`, `DATA_ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `SYSTEM_ADMIN_PASSWORD`
  (`.env.example` and RUN_LOCALLY.md show how to generate them). New values are fine for a new, empty database.
- `RISK_ENGINE_URL=http://localhost:8000`
- `GEMINI_API_KEY=` a free key from Google AI Studio. **Never commit it or paste it into a chat.**
- `GEMINI_LIVE_MODEL=gemini-4-live`

`.env` files are not in git, so nothing from the first machine's settings travels with the branch.

## 5. Test it

Sign in at http://localhost:5173 as `doctor@demo.medpilot.local` with the demo password.

**Prepare:** run a risk assessment on two or three patients (Predictive Analytics page), otherwise most patients are
"never assessed" and their scores look alike.

Click **Talk to MedPilot**, allow the microphone, then:

| # | Say | Expected |
|---|---|---|
| 1 | "Who needs me first today?" | Top 3 with reasons on screen and spoken |
| 2 | "Open the first one." | Patient Profile opens; "Voice patient" label appears |
| 3 | "Can I give ibuprofen 400 twice daily?" | Safety card; flags depend on the patient |
| 4 | "Can I give xyzabc?" | Says it could not be checked, never "safe" |
| 5 | "Fever and headache for three days." | Ranked diagnoses |
| 6 | "BP 140 over 90, temperature 101." | Card with 140, 90, 38.3 °C; saved only after **Save** |
| 7 | "Assess the risk." | Confirm card; runs only after **Save** |
| 8 | Clear the voice patient, then "check ibuprofen" | Asks you to select a patient |
| 9 | Repeat 1, 3 and 5 in Urdu or Roman Urdu | Note what it hears wrongly |

Also check a narrow (mobile) window: the card and mic sit bottom right and may cover page content. Record the time from
the end of speech to the first spoken reply for the project report.

Automated checks:

```bash
cd backend  && npx jest tests/voiceToken.test.js && npm test
cd frontend && npm test && npm run build && npx eslint src/features/voice
```

## 6. If something fails

| What you see | Likely cause and what to do |
|---|---|
| "not configured (GEMINI_API_KEY is not set)" | Key missing in `backend/.env`; restart the API |
| "could not start a session" | Wrong key, free limit reached, or the model name. Check the current Live model ID in Google's docs and set `GEMINI_LIVE_MODEL` (for example `gemini-3.8-live`, untested) |
| Session ends right after connecting | Read the reason shown above the mic and the browser console. Compare `useVoiceAgent.js` and the token config with the installed `@google/genai` docs |
| Tools run but the model answers before the result | The Live model may run tools without blocking; see its function-calling `behavior` setting |
| Microphone refused | Allow it in Chrome; the page must be on `localhost` or HTTPS |
| "No assigned adult patients" | Seed the demo data and sign in as the demo doctor |
| Diagnosis unavailable | The model service is not running or `RISK_ENGINE_URL` is unset |
| Risk assessment refused | One per patient every few seconds; wait and press Save again |

## 7. Known gaps

- Choosing a patient on pages other than Patient Profile (for example Medication Safety) does not change the voice
  patient. Check the label before speaking.
- No test yet for the Patient Profile preselecting a patient from navigation.
- Free tier: Google may use the audio to improve its products. **Demo patients only.**
- Possible later tools, not started: lab interpretation, treatment plan, literature question, follow-up.

## 8. Working rules

- Work on `voice-agent-tools`; never commit to `main`.
- Commit, push or open a pull request only when the owner asks.
- Never commit `.env` files or keys. Ask before adding dependencies.
- Report only results you actually ran and saw.
