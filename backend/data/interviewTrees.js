/**
 * Guided clinical interview: one question tree per presenting complaint.
 *
 * The doctor answers the questions with the patient; utils/interview.js turns the answers into the structured
 * history the diagnosis form needs and raises red flags. Like the guidelines, this is curated teaching content
 * that no clinician has reviewed (`REVIEW_STATUS`, repeated in every response). Red flags are prompts to think
 * and to follow the local emergency pathway, never a diagnosis or an order.
 *
 * Question:
 *   id, text, type: "yesno" | "choice" | "multi" | "number"
 *   yesno:   yes / no            { symptom?: text for the history when yes, negative?: text for "denies" when no }
 *   choice:  options: [{ value, label, symptom?, negative? }]      exactly one answer
 *   multi:   options: [{ value, label, symptom?, none?: true }]    any number; a `none` option excludes the rest
 *   number:  unit, min, max, step?                                  a measured or rated value
 *   detail:  label under which a choice or number answer is written into the notes ("Onset", "Severity")
 *   showIf:  { q: id, is: value } | { q, in: [values] }  ask only when an earlier answer matches
 *
 * Red-flag rule: { id, level: "emergency" | "urgent", message, all?: [cond], any?: [cond] }
 *   cond: { q, is } | { q, in: [values] } | { q, gte: n } | { q, lte: n }   (for a multi question `is` means "selected")
 *   A rule fires when every cond in `all` holds and, if `any` is given, at least one of those holds.
 *
 * `durationQuestion` (a number question) is appended to the chief complaint: "Chest pain for 2 days".
 */

const { REVIEW_STATUS } = require("./treatmentGuidelines");

const yesno = (id, text, extra = {}) => ({ id, type: "yesno", text, ...extra });
const choice = (id, text, options, extra = {}) => ({ id, type: "choice", text, options, ...extra });
const multi = (id, text, options, extra = {}) => ({ id, type: "multi", text, options, ...extra });
const number = (id, text, unit, min, max, extra = {}) => ({ id, type: "number", text, unit, min, max, ...extra });
const opt = (value, label, extra = {}) => ({ value, label, ...extra });
const none = (label = "None of these") => ({ value: "none", label, none: true });

const TREES = [
  {
    id: "chest-pain",
    complaint: "Chest pain",
    summary: "Character, onset, radiation and what goes with it.",
    sources: [
      { name: "NICE CG95: Chest pain of recent onset", year: 2016, url: "https://www.nice.org.uk/guidance/cg95" },
      { name: "SOCRATES pain history framework (standard clinical teaching)" },
    ],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many hours has the pain been present?", "hours", 0, 720, { detail: "Duration" }),
      yesno("now", "Is the pain present now?", { yes: { symptom: "ongoing pain at presentation" } }),
      choice(
        "onset",
        "How did it start?",
        [opt("sudden", "Suddenly, within seconds or minutes"), opt("gradual", "Gradually, over hours"), opt("days", "Over days")],
        { detail: "Onset" },
      ),
      choice(
        "character",
        "What does the pain feel like?",
        [
          opt("pressure", "Pressure, tightness or heaviness", { symptom: "central chest pressure or tightness" }),
          opt("sharp", "Sharp or stabbing", { symptom: "sharp chest pain" }),
          opt("pleuritic", "Sharp, worse on breathing or coughing", { symptom: "pleuritic chest pain" }),
          opt("burning", "Burning, related to meals or lying flat", { symptom: "burning retrosternal pain" }),
          opt("tearing", "Tearing or ripping", { symptom: "tearing chest pain" }),
          opt("other", "Something else"),
        ],
        { detail: "Character" },
      ),
      multi(
        "radiation",
        "Does it spread anywhere?",
        [
          opt("arm", "Left or both arms", { symptom: "pain radiating to the arm" }),
          opt("jaw", "Jaw or neck", { symptom: "pain radiating to the jaw or neck" }),
          opt("back", "Back, between the shoulder blades", { symptom: "pain radiating to the back" }),
          none("Stays in the chest"),
        ],
        { showIf: { q: "character", in: ["pressure", "sharp", "tearing", "other"] } },
      ),
      yesno("exertion", "Is it brought on by exertion and eased by rest?", {
        yes: { symptom: "exertional pain relieved by rest" },
        no: { negative: "exertional pattern" },
      }),
      multi("associated", "Anything with the pain?", [
        opt("sweating", "Sweating", { symptom: "diaphoresis" }),
        opt("nausea", "Nausea or vomiting", { symptom: "nausea" }),
        opt("breathless", "Breathlessness", { symptom: "shortness of breath" }),
        opt("syncope", "Fainting or near-fainting", { symptom: "syncope or presyncope" }),
        opt("palpitations", "Palpitations", { symptom: "palpitations" }),
        opt("cough", "Cough or fever", { symptom: "cough or fever" }),
        opt("legSwelling", "One swollen, painful leg", { symptom: "unilateral leg swelling" }),
        none(),
      ]),
      yesno("risk", "Known heart disease, diabetes, high blood pressure, smoking or a close relative with early heart disease?", {
        yes: { symptom: "cardiovascular risk factors" },
        no: { negative: "cardiovascular risk factors" },
      }),
      number("severity", "Pain severity (0 none, 10 worst)", "/10", 0, 10, { detail: "Severity" }),
    ],
    redFlags: [
      {
        id: "acs",
        level: "emergency",
        message:
          "Possible acute coronary syndrome: pressure-type pain with sweating, spread to the arm or jaw, or on-going at rest. Follow your emergency pathway: ECG and troponin now.",
        all: [{ q: "character", is: "pressure" }],
        any: [
          { q: "associated", is: "sweating" },
          { q: "radiation", is: "arm" },
          { q: "radiation", is: "jaw" },
          { q: "now", is: "yes" },
        ],
      },
      {
        id: "dissection",
        level: "emergency",
        message: "Tearing pain or pain spreading to the back can mean aortic dissection. Treat as an emergency and image urgently.",
        any: [
          { q: "character", is: "tearing" },
          { q: "radiation", is: "back" },
        ],
      },
      {
        id: "syncope",
        level: "emergency",
        message: "Chest pain with fainting or near-fainting: consider arrhythmia, pulmonary embolism, dissection or acute coronary syndrome.",
        all: [{ q: "associated", is: "syncope" }],
      },
      {
        id: "pe",
        level: "urgent",
        message: "Breathlessness with pleuritic pain or a swollen leg: consider pulmonary embolism and assess the probability score.",
        any: [
          { q: "character", is: "pleuritic" },
          { q: "associated", is: "legSwelling" },
        ],
        all: [{ q: "associated", is: "breathless" }],
      },
      {
        id: "exertional-angina",
        level: "urgent",
        message: "Exertional pain relieved by rest suggests angina. Arrange urgent cardiology assessment.",
        all: [{ q: "exertion", is: "yes" }],
      },
    ],
  },

  {
    id: "shortness-of-breath",
    complaint: "Shortness of breath",
    summary: "Onset, cough, wheeze and warning signs.",
    sources: [
      { name: "BTS/SIGN British guideline on the management of asthma", year: 2019 },
      { name: "NICE NG51: Sepsis recognition, diagnosis and early management", year: 2016, url: "https://www.nice.org.uk/guidance/ng51" },
    ],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many days has the breathlessness been present?", "days", 0, 365, { detail: "Duration" }),
      choice(
        "onset",
        "How did it start?",
        [opt("sudden", "Suddenly, within minutes", { symptom: "sudden-onset breathlessness" }), opt("hours", "Over hours"), opt("days", "Over days or longer")],
        { detail: "Onset" },
      ),
      choice(
        "severity",
        "How limiting is it?",
        [
          opt("exertion", "Only on heavy exertion"),
          opt("walking", "Walking on the level", { symptom: "breathlessness walking on the level" }),
          opt("speaking", "Cannot finish a sentence", { symptom: "breathless at rest, unable to complete sentences" }),
        ],
        { detail: "Limitation" },
      ),
      multi("cough", "Cough?", [
        opt("dry", "Dry cough", { symptom: "dry cough" }),
        opt("sputum", "Cough with sputum", { symptom: "productive cough" }),
        opt("blood", "Coughing up blood", { symptom: "haemoptysis" }),
        none("No cough"),
      ]),
      yesno("wheeze", "Wheeze or chest tightness?", { yes: { symptom: "wheeze" }, no: { negative: "wheeze" } }),
      yesno("fever", "Fever or chills?", { yes: { symptom: "fever" }, no: { negative: "fever" } }),
      yesno("orthopnoea", "Worse lying flat, or waking at night breathless?", { yes: { symptom: "orthopnoea or paroxysmal nocturnal dyspnoea" } }),
      yesno("swelling", "Swollen ankles?", { yes: { symptom: "ankle swelling" } }),
      yesno("chestPain", "Chest pain with it?", { yes: { symptom: "chest pain" } }),
      yesno("legPain", "A painful swollen calf, recent surgery, long travel or immobility?", {
        yes: { symptom: "risk factors for venous thromboembolism" },
      }),
    ],
    redFlags: [
      {
        id: "resp-failure",
        level: "emergency",
        message: "Cannot complete sentences: severe breathlessness. Check oxygen saturation, respiratory rate and call for help.",
        all: [{ q: "severity", is: "speaking" }],
      },
      {
        id: "haemoptysis",
        level: "urgent",
        message: "Coughing up blood: consider pulmonary embolism, infection, malignancy and tuberculosis. Arrange a chest X-ray.",
        all: [{ q: "cough", is: "blood" }],
      },
      {
        id: "pe-risk",
        level: "urgent",
        message: "Sudden breathlessness with VTE risk factors or chest pain: consider pulmonary embolism.",
        all: [{ q: "onset", is: "sudden" }],
        any: [
          { q: "legPain", is: "yes" },
          { q: "chestPain", is: "yes" },
        ],
      },
      {
        id: "heart-failure",
        level: "urgent",
        message: "Breathless lying flat with swollen ankles suggests heart failure. Check weight, oxygen saturation and consider BNP and echocardiography.",
        all: [
          { q: "orthopnoea", is: "yes" },
          { q: "swelling", is: "yes" },
        ],
      },
      {
        id: "pneumonia",
        level: "urgent",
        message: "Fever with productive cough and breathlessness: assess for pneumonia and sepsis (CURB-65, vital signs).",
        all: [
          { q: "fever", is: "yes" },
          { q: "cough", is: "sputum" },
        ],
      },
    ],
  },

  {
    id: "fever",
    complaint: "Fever",
    summary: "Duration, source symptoms and sepsis warning signs in adults.",
    sources: [
      { name: "NICE NG51: Sepsis recognition, diagnosis and early management", year: 2016, url: "https://www.nice.org.uk/guidance/ng51" },
      { name: "WHO guidance on dengue and malaria in endemic areas" },
    ],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many days has the fever lasted?", "days", 0, 90, { detail: "Duration" }),
      number("peak", "Highest temperature measured", "C", 35, 43, { step: 0.1, detail: "Highest temperature" }),
      yesno("rigors", "Shaking chills (rigors)?", { yes: { symptom: "rigors" } }),
      multi("source", "Symptoms that point to a source", [
        opt("cough", "Cough or sore throat", { symptom: "respiratory symptoms" }),
        opt("urinary", "Burning or frequent urination", { symptom: "urinary symptoms" }),
        opt("diarrhoea", "Diarrhoea or vomiting", { symptom: "gastrointestinal symptoms" }),
        opt("rash", "A rash", { symptom: "rash" }),
        opt("headache", "Severe headache or stiff neck", { symptom: "severe headache or neck stiffness" }),
        opt("jointPain", "Severe muscle or joint pain, pain behind the eyes", { symptom: "myalgia and arthralgia" }),
        opt("jaundice", "Yellow eyes or skin", { symptom: "jaundice" }),
        none(),
      ]),
      yesno("travel", "Mosquito-borne illness in the area, or travel in the last month?", {
        yes: { symptom: "exposure to malaria or dengue" },
      }),
      yesno("confusion", "Confusion, unusual drowsiness or fainting?", { yes: { symptom: "altered mental state" } }),
      yesno("passingUrine", "Passing much less urine than usual?", { yes: { symptom: "reduced urine output" } }),
      yesno("immuno", "Diabetes, chemotherapy, steroids, HIV or no spleen?", {
        yes: { symptom: "immunocompromise" },
        no: { negative: "immunocompromise" },
      }),
      yesno("bleeding", "Bleeding from the gums or nose, black stools or easy bruising?", { yes: { symptom: "bleeding tendency" } }),
    ],
    redFlags: [
      {
        id: "sepsis",
        level: "emergency",
        message: "Fever with confusion, fainting or very low urine output: possible sepsis. Check vital signs and lactate and start the sepsis pathway.",
        all: [{ q: "peak", gte: 38 }],
        any: [
          { q: "confusion", is: "yes" },
          { q: "passingUrine", is: "yes" },
        ],
      },
      {
        id: "meningitis",
        level: "emergency",
        message: "Fever with severe headache or stiff neck: consider meningitis. Do not delay assessment and antibiotics for investigations.",
        all: [{ q: "source", is: "headache" }],
      },
      {
        id: "dengue-bleeding",
        level: "urgent",
        message: "Fever with bleeding or severe pain behind the eyes in an endemic area: check platelet count and haematocrit for dengue.",
        any: [
          { q: "bleeding", is: "yes" },
          { q: "source", is: "jointPain" },
        ],
        all: [{ q: "travel", is: "yes" }],
      },
      {
        id: "malaria",
        level: "urgent",
        message: "Fever with rigors in an endemic area: send a malaria test (smear or rapid test) today.",
        all: [
          { q: "rigors", is: "yes" },
          { q: "travel", is: "yes" },
        ],
      },
      {
        id: "high-fever-immuno",
        level: "urgent",
        message: "Fever in an immunocompromised patient needs same-day assessment.",
        all: [{ q: "immuno", is: "yes" }],
      },
      {
        id: "prolonged",
        level: "urgent",
        message: "Fever for more than 7 days: look for typhoid, tuberculosis, endocarditis, abscess or malignancy.",
        all: [{ q: "duration", gte: 7 }],
      },
    ],
  },

  {
    id: "abdominal-pain",
    complaint: "Abdominal pain",
    summary: "Site, character, vomiting, bowel and urinary symptoms, and surgical warning signs.",
    sources: [
      { name: "SOCRATES pain history framework (standard clinical teaching)" },
      { name: "Bailey & Love's Short Practice of Surgery: the acute abdomen" },
    ],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many hours has the pain been present?", "hours", 0, 720, { detail: "Duration" }),
      choice(
        "site",
        "Where is the pain mainly?",
        [
          opt("epigastric", "Upper middle", { symptom: "epigastric pain" }),
          opt("ruq", "Upper right", { symptom: "right upper quadrant pain" }),
          opt("rlq", "Lower right", { symptom: "right lower quadrant pain" }),
          opt("llq", "Lower left", { symptom: "left lower quadrant pain" }),
          opt("suprapubic", "Lower middle", { symptom: "suprapubic pain" }),
          opt("flank", "Side or back, spreading to the groin", { symptom: "loin to groin pain" }),
          opt("diffuse", "All over", { symptom: "diffuse abdominal pain" }),
        ],
        { detail: "Site" },
      ),
      choice(
        "character",
        "What is it like?",
        [
          opt("colicky", "Comes and goes in waves", { symptom: "colicky pain" }),
          opt("constant", "Constant and steady", { symptom: "constant pain" }),
          opt("burning", "Burning, linked to food", { symptom: "burning pain related to meals" }),
        ],
        { detail: "Character" },
      ),
      yesno("movement", "Worse with movement, coughing or bumps in the road?", { yes: { symptom: "pain worse on movement" } }),
      multi("vomiting", "Vomiting?", [
        opt("vomit", "Vomiting", { symptom: "vomiting" }),
        opt("blood", "Blood or coffee-ground vomit", { symptom: "haematemesis" }),
        opt("bile", "Green (bile) vomit", { symptom: "bilious vomiting" }),
        none("No vomiting"),
      ]),
      multi("bowel", "Bowels", [
        opt("diarrhoea", "Diarrhoea", { symptom: "diarrhoea" }),
        opt("constipation", "Not opened bowels or passed wind", { symptom: "absolute constipation" }),
        opt("blood", "Black stools or blood in the stool", { symptom: "melaena or rectal bleeding" }),
        none("Normal"),
      ]),
      yesno("fever", "Fever?", { yes: { symptom: "fever" }, no: { negative: "fever" } }),
      yesno("urinary", "Burning on urination or blood in the urine?", { yes: { symptom: "urinary symptoms" } }),
      yesno("pregnancy", "Could she be pregnant, or is there vaginal bleeding?", { yes: { symptom: "possible pregnancy or vaginal bleeding" } }),
      yesno("weightLoss", "Unintended weight loss or loss of appetite over weeks?", { yes: { symptom: "weight loss" } }),
    ],
    redFlags: [
      {
        id: "peritonitis",
        level: "emergency",
        message: "Constant pain that is worse on movement with fever or vomiting suggests peritonitis. Examine for guarding and refer for surgical review.",
        all: [
          { q: "character", is: "constant" },
          { q: "movement", is: "yes" },
        ],
        any: [
          { q: "fever", is: "yes" },
          { q: "vomiting", is: "vomit" },
        ],
      },
      {
        id: "gi-bleed",
        level: "emergency",
        message: "Blood in vomit or black stools: possible gastrointestinal bleed. Check pulse, blood pressure and haemoglobin and resuscitate if unstable.",
        any: [
          { q: "vomiting", is: "blood" },
          { q: "bowel", is: "blood" },
        ],
      },
      {
        id: "obstruction",
        level: "urgent",
        message: "Bilious vomiting or not passing stool or wind with colicky pain: consider bowel obstruction.",
        any: [
          { q: "vomiting", is: "bile" },
          { q: "bowel", is: "constipation" },
        ],
      },
      {
        id: "ectopic",
        level: "emergency",
        message: "Abdominal pain with possible pregnancy or vaginal bleeding: exclude ectopic pregnancy with a pregnancy test before anything else.",
        all: [{ q: "pregnancy", is: "yes" }],
      },
      {
        id: "appendicitis",
        level: "urgent",
        message: "Lower right pain with fever or vomiting: consider appendicitis and arrange same-day surgical assessment.",
        all: [{ q: "site", is: "rlq" }],
        any: [
          { q: "fever", is: "yes" },
          { q: "vomiting", is: "vomit" },
        ],
      },
      {
        id: "weight-loss",
        level: "urgent",
        message: "Abdominal pain with weight loss: consider malignancy and arrange investigation.",
        all: [{ q: "weightLoss", is: "yes" }],
      },
    ],
  },

  {
    id: "headache",
    complaint: "Headache",
    summary: "Onset, severity, neurological symptoms and warning signs.",
    sources: [{ name: "NICE CG150: Headaches in over 12s", year: 2015, url: "https://www.nice.org.uk/guidance/cg150" }],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many days has this headache lasted (or how long has the pattern been going on)?", "days", 0, 3650, { detail: "Duration" }),
      choice(
        "onset",
        "How did it start?",
        [
          opt("thunderclap", "Worst headache of my life, peaking within a minute", { symptom: "thunderclap headache" }),
          opt("gradual", "Built up over minutes to hours"),
          opt("chronic", "A long-standing recurring pattern"),
        ],
        { detail: "Onset" },
      ),
      choice(
        "site",
        "Where is it?",
        [
          opt("one-side", "One side, throbbing", { symptom: "unilateral throbbing headache" }),
          opt("band", "Both sides, like a tight band", { symptom: "bilateral pressing headache" }),
          opt("behind-eye", "Around or behind one eye", { symptom: "periorbital headache" }),
          opt("other", "Elsewhere"),
        ],
        { detail: "Site" },
      ),
      number("severity", "Severity (0 none, 10 worst)", "/10", 0, 10, { detail: "Severity" }),
      multi("associated", "With the headache", [
        opt("nausea", "Nausea or vomiting", { symptom: "nausea and vomiting" }),
        opt("light", "Light or sound sensitivity", { symptom: "photophobia or phonophobia" }),
        opt("aura", "Visual disturbance before it", { symptom: "visual aura" }),
        opt("neck", "Stiff neck", { symptom: "neck stiffness" }),
        opt("fever", "Fever", { symptom: "fever" }),
        opt("weakness", "Weakness, numbness, slurred speech or confusion", { symptom: "focal neurological symptoms" }),
        opt("redEye", "Red, watering eye", { symptom: "red watering eye" }),
        none(),
      ]),
      yesno("injury", "A head injury in the last few weeks?", { yes: { symptom: "recent head injury" } }),
      yesno("positional", "Worse lying down, on waking or when coughing or straining?", { yes: { symptom: "headache worse on lying, coughing or straining" } }),
      yesno("age", "Is the patient over 50 with a new type of headache, jaw pain on chewing or scalp tenderness?", {
        yes: { symptom: "new headache over 50 with jaw claudication or scalp tenderness" },
      }),
      yesno("analgesic", "Pain relief on more than 10 days a month?", { yes: { symptom: "frequent analgesic use" } }),
    ],
    redFlags: [
      {
        id: "sah",
        level: "emergency",
        message: "Thunderclap headache: exclude subarachnoid haemorrhage with an urgent CT head and, if negative, lumbar puncture as per local protocol.",
        all: [{ q: "onset", is: "thunderclap" }],
      },
      {
        id: "meningitis",
        level: "emergency",
        message: "Headache with fever and a stiff neck: consider meningitis and act without waiting for investigations.",
        all: [
          { q: "associated", is: "fever" },
          { q: "associated", is: "neck" },
        ],
      },
      {
        id: "focal-neuro",
        level: "emergency",
        message: "Headache with weakness, numbness, speech disturbance or confusion: urgent neurological assessment and brain imaging.",
        all: [{ q: "associated", is: "weakness" }],
      },
      {
        id: "gca",
        level: "urgent",
        message: "New headache over 50 with jaw claudication or scalp tenderness: consider giant cell arteritis; check ESR and CRP the same day.",
        all: [{ q: "age", is: "yes" }],
      },
      {
        id: "raised-icp",
        level: "urgent",
        message: "Headache worse lying down or on straining, or after a head injury: consider raised intracranial pressure or a bleed and arrange imaging.",
        any: [
          { q: "positional", is: "yes" },
          { q: "injury", is: "yes" },
        ],
      },
      {
        id: "cluster",
        level: "urgent",
        message: "Severe pain around one eye with a red, watering eye: consider cluster headache or acute angle-closure glaucoma.",
        all: [
          { q: "site", is: "behind-eye" },
          { q: "associated", is: "redEye" },
        ],
      },
    ],
  },

  {
    id: "diabetes-symptoms",
    complaint: "Increased thirst and urination",
    summary: "Symptoms of high blood sugar and signs of ketoacidosis.",
    sources: [
      { name: "ADA Standards of Medical Care in Diabetes: classification and diagnosis" },
      { name: "WHO Classification of Diabetes Mellitus", year: 2019 },
    ],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many weeks have the symptoms been present?", "weeks", 0, 520, { detail: "Duration" }),
      yesno("thirst", "Excessive thirst?", { yes: { symptom: "polydipsia" }, no: { negative: "polydipsia" } }),
      yesno("polyuria", "Passing large amounts of urine, including at night?", { yes: { symptom: "polyuria and nocturia" }, no: { negative: "polyuria" } }),
      yesno("weight", "Weight loss without trying?", { yes: { symptom: "unintentional weight loss" }, no: { negative: "weight loss" } }),
      yesno("fatigue", "Unusual tiredness?", { yes: { symptom: "fatigue" } }),
      yesno("vision", "Blurred vision?", { yes: { symptom: "blurred vision" } }),
      yesno("infections", "Recurrent thrush, skin infections or slow-healing wounds?", { yes: { symptom: "recurrent infections or slow wound healing" } }),
      yesno("tingling", "Tingling or numbness in the feet?", { yes: { symptom: "peripheral neuropathy symptoms" } }),
      yesno("family", "A parent or sibling with diabetes?", { yes: { symptom: "family history of diabetes" }, no: { negative: "family history of diabetes" } }),
      multi("dka", "Any of these now?", [
        opt("vomiting", "Vomiting", { symptom: "vomiting" }),
        opt("abdominal", "Abdominal pain", { symptom: "abdominal pain" }),
        opt("breathing", "Deep, fast breathing", { symptom: "deep rapid breathing" }),
        opt("drowsy", "Drowsiness or confusion", { symptom: "drowsiness or confusion" }),
        opt("fruity", "Fruity breath smell", { symptom: "ketotic breath" }),
        none(),
      ]),
    ],
    redFlags: [
      {
        id: "dka",
        level: "emergency",
        message: "Thirst and urination with vomiting, deep breathing or drowsiness: possible diabetic ketoacidosis or hyperosmolar state. Check capillary glucose and ketones now.",
        all: [
          { q: "polyuria", is: "yes" },
          { q: "thirst", is: "yes" },
        ],
        any: [
          { q: "dka", is: "vomiting" },
          { q: "dka", is: "breathing" },
          { q: "dka", is: "drowsy" },
          { q: "dka", is: "fruity" },
        ],
      },
      {
        id: "new-diabetes",
        level: "urgent",
        message: "Classic symptoms with weight loss: check a random glucose today and an HbA1c; a glucose of 200 mg/dL or more with symptoms is diagnostic.",
        all: [
          { q: "polyuria", is: "yes" },
          { q: "weight", is: "yes" },
        ],
      },
    ],
  },

  {
    id: "urinary-symptoms",
    complaint: "Urinary symptoms",
    summary: "Burning, frequency, blood and signs that the kidney is involved.",
    sources: [
      { name: "NICE NG109: Urinary tract infection (lower): antimicrobial prescribing", year: 2018, url: "https://www.nice.org.uk/guidance/ng109" },
      { name: "EAU Guidelines on Urological Infections" },
    ],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many days have the symptoms been present?", "days", 0, 365, { detail: "Duration" }),
      yesno("burning", "Burning or pain when passing urine?", { yes: { symptom: "dysuria" }, no: { negative: "dysuria" } }),
      yesno("frequency", "Needing to pass urine much more often or urgently?", { yes: { symptom: "urinary frequency and urgency" } }),
      yesno("blood", "Blood in the urine?", { yes: { symptom: "haematuria" }, no: { negative: "haematuria" } }),
      yesno("loin", "Pain in the side or back?", { yes: { symptom: "loin pain" }, no: { negative: "loin pain" } }),
      yesno("fever", "Fever or shaking chills?", { yes: { symptom: "fever or rigors" }, no: { negative: "fever" } }),
      yesno("vomiting", "Vomiting, so that fluids and tablets are not staying down?", { yes: { symptom: "vomiting" } }),
      yesno("discharge", "Discharge, or a new sexual partner?", { yes: { symptom: "genital discharge or sexual risk" } }),
      yesno("retention", "Hard to start the stream, weak stream, or unable to pass urine?", { yes: { symptom: "voiding difficulty" } }),
      yesno("pregnant", "Could she be pregnant?", { yes: { symptom: "possible pregnancy" } }),
      yesno("risk", "Diabetes, kidney stones, a catheter, or kidney disease?", { yes: { symptom: "complicating factors for urinary infection" } }),
    ],
    redFlags: [
      {
        id: "pyelonephritis",
        level: "urgent",
        message: "Urinary symptoms with fever and loin pain: possible pyelonephritis. Send urine culture, check renal function and consider admission if unwell.",
        all: [
          { q: "fever", is: "yes" },
          { q: "loin", is: "yes" },
        ],
      },
      {
        id: "retention",
        level: "emergency",
        message: "Unable to pass urine: assess for acute retention (bladder scan, catheter) and look for the cause.",
        all: [{ q: "retention", is: "yes" }],
      },
      {
        id: "haematuria",
        level: "urgent",
        message: "Visible blood in the urine without an infection picture needs investigation (urinalysis, imaging, referral) rather than antibiotics alone.",
        all: [{ q: "blood", is: "yes" }],
      },
      {
        id: "pregnancy",
        level: "urgent",
        message: "Urinary infection in pregnancy needs a urine culture and a pregnancy-safe antibiotic.",
        all: [{ q: "pregnant", is: "yes" }],
      },
    ],
  },

  {
    id: "back-pain",
    complaint: "Low back pain",
    summary: "Character, leg symptoms and the warning signs for serious causes.",
    sources: [{ name: "NICE NG59: Low back pain and sciatica in over 16s", year: 2016, url: "https://www.nice.org.uk/guidance/ng59" }],
    durationQuestion: "duration",
    questions: [
      number("duration", "How many weeks has the pain been present?", "weeks", 0, 520, { detail: "Duration" }),
      choice(
        "onset",
        "How did it start?",
        [opt("injury", "After a lift, fall or injury", { symptom: "pain after injury" }), opt("gradual", "Gradually, no clear cause")],
        { detail: "Onset" },
      ),
      yesno("leg", "Pain travelling down a leg below the knee?", { yes: { symptom: "radicular leg pain" }, no: { negative: "radicular pain" } }),
      yesno("weakness", "Weakness or numbness in a leg or foot?", { yes: { symptom: "leg weakness or numbness" } }),
      multi("sphincter", "Bladder, bowel or sensation", [
        opt("retention", "Difficulty passing urine or loss of bladder control", { symptom: "bladder dysfunction" }),
        opt("bowel", "Loss of bowel control", { symptom: "faecal incontinence" }),
        opt("saddle", "Numbness between the legs or around the back passage", { symptom: "saddle numbness" }),
        none(),
      ]),
      yesno("night", "Pain at night or at rest, not eased by changing position?", { yes: { symptom: "night or rest pain" } }),
      yesno("weight", "Unintended weight loss?", { yes: { symptom: "weight loss" } }),
      yesno("fever", "Fever, or an infection, injections or drug use recently?", { yes: { symptom: "fever or infection risk" } }),
      yesno("cancer", "A past cancer, or steroid use for long periods?", { yes: { symptom: "history of cancer or prolonged steroids" } }),
      yesno("morning", "Stiffness for more than 30 minutes in the morning, improving with exercise, in someone under 40?", {
        yes: { symptom: "inflammatory back pain pattern" },
      }),
    ],
    redFlags: [
      {
        id: "cauda-equina",
        level: "emergency",
        message: "Back pain with bladder, bowel or saddle symptoms: possible cauda equina syndrome. Emergency MRI and surgical referral.",
        any: [
          { q: "sphincter", is: "retention" },
          { q: "sphincter", is: "bowel" },
          { q: "sphincter", is: "saddle" },
        ],
      },
      {
        id: "infection",
        level: "urgent",
        message: "Back pain with fever or infection risk: consider spinal infection (discitis, epidural abscess); send ESR, CRP and blood cultures and image the spine.",
        all: [{ q: "fever", is: "yes" }],
      },
      {
        id: "malignancy",
        level: "urgent",
        message: "Back pain with weight loss, night pain or a past cancer: consider spinal metastases or myeloma and arrange imaging.",
        any: [
          { q: "weight", is: "yes" },
          { q: "night", is: "yes" },
          { q: "cancer", is: "yes" },
        ],
      },
      {
        id: "progressive-weakness",
        level: "urgent",
        message: "Leg weakness with back pain: examine power, reflexes and sensation and arrange urgent imaging if there is a deficit.",
        all: [{ q: "weakness", is: "yes" }],
      },
      {
        id: "fracture",
        level: "urgent",
        message: "Back pain after injury with steroid use or a past cancer: consider vertebral fracture.",
        all: [{ q: "onset", is: "injury" }],
        any: [{ q: "cancer", is: "yes" }],
      },
    ],
  },
];

const byId = new Map(TREES.map((tree) => [tree.id, tree]));

module.exports = { TREES, REVIEW_STATUS, getTree: (id) => byId.get(id) ?? null };
