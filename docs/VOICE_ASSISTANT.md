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
| Tested | Automated and browser tests with the model **played by the test** (no real Grok, Claude or Gemini call yet) |
| **Never tested** | A real voice session, the model name `gemini-4-live`, Urdu, reply speed, the screens in a browser, a Docker build |

Last run (first machine): frontend `npm test` 567 passed, `npm run build` succeeded; backend `npm test` 1856 passed,
674 skipped (these include database tests that need `TEST_DATABASE_URL`).

**First job on the new machine: section 5.** The live connection is the biggest unknown.

## 2a. The model: Grok (default), Claude (secondary), Gemini Live (optional)

The assistant runs on a text model. `GET /api/voice/config` tells the page which one: `VOICE_PROVIDER` if set (`grok`, `claude`, `gemini`);
otherwise Grok if `XAI_API_KEY` is set, else Claude if `ANTHROPIC_API_KEY` is set. With no key at all it is Grok, and the page says `XAI_API_KEY` is missing.

| | Grok (default) | Claude (secondary) | Gemini Live (optional) |
|---|---|---|---|
| Needs | `XAI_API_KEY`, `VOICE_GROK_MODEL` (use the id the xAI console lists) | `ANTHROPIC_API_KEY` | `VOICE_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL` |
| Hearing | Browser speech recognition (Chrome, needs internet) **or the doctor types** | same | Raw audio to the model |
| Speaking | Browser speech synthesis | same | Model audio |
| Server code | `voiceGrokService.js` (plain `fetch` to `api.x.ai/v1`) | `voiceClaudeService.js` (default `claude-sonnet-5-5`, effort low) | `voiceTokenService.js` (locked single-use token, direct browser connection) |

Grok and Claude share one route, `POST /api/voice/chat` (doctors only), one conversation format, and `voiceChatCommon.js` (system prompt, tool list, input checks).
`voiceChatService.js` picks the model. The browser side is `hooks/useChatVoiceAgent.js`. All three modes use the same ten tools and cards (`registry.js`),
so the safety rules in section 3 hold for each. The tool list lives once, in `backend/services/voiceTokenService.js`.
In text mode a screen event such as Save is sent to the model as an "on screen, not said by the doctor" note.

## 3. How it works

```
Doctor speaks or types ─text─> POST /api/voice/chat ──> Grok/Claude ──tool call──> frontend/src/features/voice/tools/registry.js
   <── answer read aloud ──────────  <── text + tool calls ──        <──short result──     └──> existing Express API (doctor's login)
```

- The browser turns speech into text (Chrome) or takes typed text, and sends the conversation to `POST /api/voice/chat` (doctors only).
  The API keys stay on the server.
- The server fixes the model, the system instruction and the tool list (`backend/services/voiceChatCommon.js`, which reuses the tool list in
  `voiceTokenService.js`). The handlers are in the frontend `registry.js`. **Change both together.**
- The model's tool calls run in the browser with the doctor's own login, and the short result goes back to the model.

| Tool | What it does | Existing API | Writes data? |
|---|---|---|---|
| `morning_round` + `open_priority_patient` | Top 3 patients by priority score, then opens one | `GET /api/predictive/cohort/triage` | No |
| `check_medication` | Drug safety rules for the patient | `POST /api/medication-safety/check` | No |
| `patient_briefing` | Ranks what matters in the stored record (labs, vitals trend, alerts, overdue follow-ups, why on today's list) | `GET /api/clinical-data/patient/:id/overview`, `GET /api/decision-support/patients/:id/lab-interpretation`, alerts and follow-ups | No |
| `run_diagnosis` | Diagnosis model | `POST /api/clinical-support/diagnosis` | No |
| `start_interview`, `answer_interview`, `finish_interview` | Guided interview by voice: the model fills answers only from what the doctor clearly said, the app asks the rest; the server's summary raises the red flags | `GET /api/decision-support/interviews[/:id]`, `POST .../interviews/:id/summary` | No (patient-independent) |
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
- `XAI_API_KEY=` your Grok key and `VOICE_GROK_MODEL=` the model id from the xAI console, and/or `ANTHROPIC_API_KEY=` your Claude key.
  **Never commit a key or paste it into a chat.** (`VOICE_CLAUDE_MODEL` is optional; default `claude-sonnet-5-5`.)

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
| "not configured (XAI_API_KEY is not set)" (or ANTHROPIC_API_KEY) | Key missing in `backend/.env`; restart the API (it reads `.env` only at startup) |
| "rejected the server's API key" | The key is wrong or has no credit: check it in the xAI or Anthropic console |
| "request was rejected ... VOICE_GROK_MODEL" | The Grok model id is wrong: copy it from the xAI console |
| "busy" / "too many requests" | The AI limit is 30 requests a minute per address (`AI_RATE_LIMIT`); wait a moment |
| "This browser cannot hear you" | Speech recognition needs Chrome and internet; type the request instead |
| Microphone refused | Allow it in Chrome; the page must be on `localhost` or HTTPS. Typing always works |
| Answer shown but not spoken | The browser has no voice for that language (common for Urdu): the text still shows |
| "No assigned adult patients" | Seed the demo data and sign in as the demo doctor |
| Diagnosis unavailable | The model service is not running or `RISK_ENGINE_URL` is unset |
| Risk assessment refused | One per patient every few seconds; wait and press Save again |

## 7. Known gaps

- The voice patient now follows the patient chosen on Patient Profile, Medication Safety, Clinical Support and
  Predictive Analytics. Other pages (X-ray, calculators) do not set it: check the label before speaking.
- Browser tests: `e2e/tests/voice.spec.js` (`--project=voice`) plays the model itself (`fakeClaude.js`, `fakeGemini.js`), so it needs
  no key: 16 tests pass against the real API, database and model service. Start the backend with `LOGIN_RATE_LIMIT=500
  API_RATE_LIMIT=5000 AI_RATE_LIMIT=5000` (the AI limit is 30 a minute per address, which a full run exceeds).
  E17 talks to the real model: `E2E_LIVE_CHAT=1` with `XAI_API_KEY` (or `ANTHROPIC_API_KEY`) set on the backend.
- Never tested with a real model: the Grok and Claude routes (no key was available; the Grok default model id is unverified) and a real spoken session in either mode.
- In Grok and Claude mode the doctor can type; speech recognition is Chrome-only and needs internet. Urdu recognition depends on the browser,
  and many desktops have no Urdu voice for the spoken answer (the text still shows).
- Free tier: Google may use the audio to improve its products. **Demo patients only.**
- Possible later tools, not started: lab interpretation, treatment plan, literature question, follow-up.

## 8. Working rules

- Work on `voice-agent-tools`; never commit to `main`.
- Commit, push or open a pull request only when the owner asks.
- Never commit `.env` files or keys. Ask before adding dependencies.
- Report only results you actually ran and saw.
