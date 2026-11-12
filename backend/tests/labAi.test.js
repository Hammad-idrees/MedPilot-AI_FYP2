// The AI explanation of lab results, with a fake Claude client: nothing reaches the paid API.
jest.mock("../services/medicationSafetyService", () => ({
  loadPatientForDoctor: jest.fn(async () => ({
    id: 5,
    fullName: "Rashid Mehmood",
    cnic: "35202-2222222-2",
    phoneNumber: "0300-1234567",
    dateOfBirth: new Date("1965-06-15"),
    gender: "MALE",
    chronicDiseases: "Type 2 diabetes",
    currentMedications: "Metformin",
  })),
  parseCurrentMedications: (text) => String(text || "").split(",").filter(Boolean).map((drugName) => ({ drugName: drugName.trim() })),
}));

const { explainLabs } = require("../services/labAiService");

const latest = [
  { testCode: "B12", testName: "Vitamin B12", value: 150, unit: "pg/mL", refLow: 200, refHigh: 900, flag: "LOW", reportDate: new Date() },
  { testCode: "HB", testName: "Haemoglobin", value: 14, unit: "g/dL", refLow: 13.5, refHigh: 17.5, flag: "NORMAL", reportDate: new Date() },
];
const interpretation = { trends: [], patterns: [{ title: "Low vitamin B12" }] };

function fakeClient(answer) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: jest.fn(async (params) => {
          calls.push(params);
          return { model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify(answer) }] };
        }),
      },
    },
  };
}

const answer = {
  overview: "Low B12, probably from long-term metformin.",
  keyFindings: [{ title: "Low B12", explanation: "Metformin lowers B12.", tests: ["Vitamin B12"], urgency: "critical" }],
  possibleExplanations: [{ explanation: "Metformin-associated B12 deficiency", basedOn: "B12 150 on metformin" }],
  nextSteps: ["Check MCV and a blood film"],
  reassuring: ["Haemoglobin normal"],
  caveats: [],
};

test("sends the results with ranges and the patient's medicines, but no identifiers", async () => {
  const client = fakeClient(answer);
  await explainLabs(1, 5, { latest, interpretation, client });
  const text = client.calls[0].messages[0].content;
  expect(text).toMatch(/Vitamin B12: 150 pg\/mL \(normal 200-900\) low, 0 days ago/);
  expect(text).toMatch(/Current medicines: Metformin/);
  expect(text).toMatch(/Patterns MedPilot's rules found: Low vitamin B12/);
  expect(text).not.toMatch(/Rashid|Mehmood|35202|2222222|0300|1965/);
});

test("returns a bounded explanation, fixing an unknown urgency, labelled as AI", async () => {
  const out = await explainLabs(1, 5, { latest, interpretation, client: fakeClient(answer) });
  expect(out.model).toBe("claude-sonnet-5-5");
  expect(out.keyFindings[0]).toMatchObject({ title: "Low B12", urgency: "routine" });
  expect(out.possibleExplanations[0].basedOn).toBe("B12 150 on metformin");
  expect(out.note).toMatch(/not a diagnosis/);
});
