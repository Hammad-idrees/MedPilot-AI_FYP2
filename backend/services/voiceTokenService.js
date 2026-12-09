// Short-lived Gemini Live tokens for the doctor's voice assistant. The real key stays on the server; the token is
// single-use and locks the model, the instructions and the tool list, so a browser cannot change them.
const { GoogleGenAI } = require("@google/genai");
const { AppError } = require("../utils/errors");
const logger = require("../utils/logger");

const DEFAULT_MODEL = "gemini-4-live";
const SESSION_MINUTES = 30;
const START_WINDOW_MS = 60 * 1000;

const SYSTEM_INSTRUCTION = [
  "You are the voice assistant of MedPilot, used by a doctor.",
  "Speak briefly: at most three short sentences. Answer in the language the doctor uses (English or Urdu).",
  "Use the tools for every clinical fact. Never give your own diagnosis, risk estimate, dose or drug safety opinion.",
  "Only repeat what a tool returned. If something is missing, say it is not recorded.",
  "A drug is never safe when a tool says it was not fully checked.",
  "Tools that save data only prepare it: tell the doctor to check the card and press Save. Never say it is saved until you are told so.",
  "You cannot see which patient is open on screen. Never ask which patient: call the tool, and only if it says no patient is selected, ask the doctor to select one.",
  "Routing: new symptoms or a complaint go to run_diagnosis; a drug name goes to check_medication; asking about the record, labs, alerts or how the patient is doing goes to patient_briefing; the whole list goes to morning_round.",
  "Interview: when the doctor asks for an interview, call start_interview, then ask each question in plain words and record only what the doctor clearly says with answer_interview. If the doctor narrates several facts at once, record them together and ask only for what is missing. Call finish_interview when done, and say any emergency red flag first.",
  "After a briefing, say the most serious items first in at most three sentences, then offer one next step such as a medication check or a diagnosis.",
  "Give symptoms to the diagnosis tool in English or Roman Urdu, never in Urdu script.",
].join(" ");

const text = (description) => ({ type: "STRING", description });
const number = (description) => ({ type: "NUMBER", description });

const TOOL_DECLARATIONS = [
  { name: "morning_round", description: "Rank the doctor's patients by priority and show the top three with reasons. Use only for 'who needs me first?' or 'start my day', about the whole list, never about one patient." },
  {
    name: "open_priority_patient",
    description: "Open one of the patients from the priority list and make them the current patient. Use only when the doctor says to open or go to a patient by number, e.g. 'open the second one'. Never for symptoms.",
    parameters: { type: "OBJECT", properties: { rank: { type: "INTEGER", description: "1, 2 or 3" } }, required: ["rank"] },
  },
  {
    name: "patient_briefing",
    description:
      "Brief the doctor on the current patient from the stored record: abnormal labs, vital sign trends, open alerts, overdue follow-ups and why the patient is on today's list. Use for 'brief me', 'prepare me for this patient', 'what should I know', 'anything urgent with this patient', 'how is this patient doing'. Only when the doctor asks about the stored record. Never when the doctor describes new symptoms (that is run_diagnosis). Needs no values from the doctor.",
  },
  {
    name: "check_medication",
    description: "Run the medication safety rules for the current patient.",
    parameters: {
      type: "OBJECT",
      properties: {
        drugs: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { drugName: text("Drug name"), dose: text("For example 400 mg"), frequency: text("For example twice daily") },
            required: ["drugName"],
          },
        },
      },
      required: ["drugs"],
    },
  },
  {
    name: "run_diagnosis",
    description: "Run the diagnosis model for the current patient. Use whenever the doctor describes symptoms or a complaint, even briefly, e.g. 'fever and headache for three days'. Ask for symptoms only if the doctor gave none.",
    parameters: {
      type: "OBJECT",
      properties: {
        chiefComplaint: text("Main complaint in a few words"),
        symptoms: { type: "ARRAY", items: text("One symptom") },
        daysOfIllness: { type: "INTEGER" },
      },
      required: ["chiefComplaint", "symptoms"],
    },
  },
  {
    name: "record_vitals",
    description: "Prepare vital signs for the current patient. The doctor must press Save. Send only values the doctor said.",
    parameters: {
      type: "OBJECT",
      properties: {
        systolicBp: number("mmHg"),
        diastolicBp: number("mmHg"),
        heartRate: number("beats per minute"),
        respiratoryRate: number("breaths per minute"),
        temperatureC: number("Celsius"),
        temperatureF: number("Fahrenheit, if the doctor said Fahrenheit"),
        spo2: number("percent"),
        glucoseMgDl: number("mg/dL"),
        weightKg: number("kg"),
      },
    },
  },
  { name: "assess_risk", description: "Prepare a chronic disease risk assessment for the current patient. The doctor must press Save to run it." },
  {
    name: "start_interview",
    description:
      "Start the guided clinical interview for a complaint: chest pain, shortness of breath, fever, abdominal pain, headache, increased thirst and urination, urinary symptoms or low back pain. Use only when the doctor asks for an interview or a guided history, not for a plain list of symptoms.",
    parameters: { type: "OBJECT", properties: { complaint: text("The complaint, e.g. chest pain") }, required: ["complaint"] },
  },
  {
    name: "answer_interview",
    description:
      "Record answers to the open interview's questions. Send an entry only for something the doctor clearly said; never guess. Several answers can be sent at once when the doctor narrates. Send a corrected value to change an answer, or 'skip' to skip a question.",
    parameters: {
      type: "OBJECT",
      properties: {
        answers: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              questionId: text("The id of the question, from start_interview or the last answer_interview"),
              value: text("yes or no; the option value; several option values separated by commas; a number; or skip"),
            },
            required: ["questionId", "value"],
          },
        },
      },
      required: ["answers"],
    },
  },
  {
    name: "finish_interview",
    description: "Finish the open interview and show its summary with any warning signs. Use when the doctor says they are done or every question has been answered.",
  },
];

const liveConfig = () => ({
  responseModalities: ["AUDIO"],
  systemInstruction: SYSTEM_INSTRUCTION,
  tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
  inputAudioTranscription: {},
  outputAudioTranscription: {},
});

async function createVoiceToken(now = Date.now()) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AppError("The voice assistant is not configured (GEMINI_API_KEY is not set).", 503);

  const model = process.env.GEMINI_LIVE_MODEL || DEFAULT_MODEL;
  const config = liveConfig();
  try {
    const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
    const token = await client.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + SESSION_MINUTES * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(now + START_WINDOW_MS).toISOString(),
        liveConnectConstraints: { model, config },
      },
    });
    return { token: token.name, model, config };
  } catch (error) {
    logger.warn("Voice token request failed", { status: error?.status ?? null, model });
    throw new AppError("The voice service could not start a session. Check the key, the model name and the free limit.", 502);
  }
}

module.exports = { createVoiceToken, SYSTEM_INSTRUCTION, TOOL_DECLARATIONS };
