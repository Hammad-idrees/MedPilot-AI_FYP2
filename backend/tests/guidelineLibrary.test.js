// The guideline library review workflow, against an in-memory stand-in for the database.
const mockRows = [];
let mockNextId = 1;
const mockPick = (where = {}) =>
  mockRows.filter((r) => Object.entries(where).every(([k, v]) => (v && typeof v === "object" && "in" in v ? v.in.includes(r[k]) : r[k] === v)));
const mockWithUsers = (r) => r && { ...r, draftedBy: { id: r.draftedById, fullName: "Ali Raza" }, reviewedBy: r.reviewedById ? { id: r.reviewedById, fullName: "Sara Khan" } : null };

jest.mock("../utils/prisma", () => ({
  guidelineVersion: {
    findMany: jest.fn(async ({ where } = {}) => mockPick(where).map(mockWithUsers)),
    findUnique: jest.fn(async ({ where }) => mockWithUsers(mockRows.find((r) => r.id === where.id))),
    findFirst: jest.fn(async ({ where }) => mockPick(where).sort((a, b) => b.version - a.version)[0] ?? null),
    create: jest.fn(async ({ data }) => {
      const row = { id: mockNextId++, status: "DRAFT", createdAt: new Date(), updatedAt: new Date(), reviewedById: null, ...data };
      mockRows.push(row);
      return mockWithUsers(row);
    }),
    update: jest.fn(async ({ where, data }) => {
      const row = mockRows.find((r) => r.id === where.id);
      Object.assign(row, data, { updatedAt: new Date() });
      return mockWithUsers(row);
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      const hit = mockPick(where);
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    }),
  },
  $transaction: jest.fn(async (ops) => Promise.all(ops)),
}));
jest.mock("../services/treatmentAiService", () => ({ draftGuideline: jest.fn() }));

const library = require("../services/guidelineLibraryService");
const { draftGuideline } = require("../services/treatmentAiService");
const { GUIDELINES } = require("../data/treatmentGuidelines");

const doctor = { id: 7 };
const reviewer = { id: 8 };

const malaria = {
  name: "Uncomplicated falciparum malaria",
  category: "Infection",
  aliases: ["falciparum malaria", "malaria"],
  excludes: ["severe", "cerebral"],
  appliesTo: { sex: "ANY", notPregnant: false },
  summary: "Confirm with a rapid test or film, then an artemisinin combination.",
  nonDrug: ["Bed nets"],
  regimens: [
    {
      // a drug the safety knowledge base does not know, so the draft carries a "cannot be safety-checked" warning
      label: "Dihydroartemisinin-piperaquine",
      line: "first",
      when: "Confirmed uncomplicated P. falciparum.",
      drugs: [{ drugName: "Dihydroartemisinin-piperaquine", dose: "120 mg", route: "Oral", frequency: "Once daily", duration: "3 days", note: "" }],
      cautions: ["Take with fatty food."],
    },
  ],
  monitoring: ["Fever at 72 hours"],
  redFlags: ["Confusion, jaundice or inability to drink: severe malaria, admit."],
  followUp: { interval: "3 days", note: "" },
  relatedCalculators: [],
  sources: [{ name: "WHO Guidelines for malaria", year: 2023 }],
};

beforeEach(() => {
  mockRows.length = 0;
  mockNextId = 1;
  library.invalidate();
  draftGuideline.mockResolvedValue({ content: malaria, model: "claude-sonnet-5-5" });
});

test("an AI draft is saved as a DRAFT with its checks, and is not used for patients", async () => {
  const { version } = await library.draftWithAi(doctor, { condition: "Malaria", sourceNotes: "WHO 2023" });
  expect(version).toMatchObject({ status: "DRAFT", origin: "AI", slug: "uncomplicated-falciparum-malaria", version: 1, aiModel: "claude-sonnet-5-5" });
  expect(version.validation.ok).toBe(true);
  // the drug MedPilot cannot check is a warning, not an error
  expect(version.validation.warnings.join(" ")).toMatch(/cannot be safety-checked/);
  expect((await library.activeGuidelines()).some((g) => g.id === version.slug)).toBe(false);
});

test("approval needs the warnings acknowledged, then publishes with the reviewer and a review date", async () => {
  const { version } = await library.draftWithAi(doctor, { condition: "Malaria" });
  await expect(library.approve(reviewer, version.id, {})).rejects.toMatchObject({ statusCode: 409, details: { code: "WARNINGS_NOT_ACKNOWLEDGED" } });

  const { version: published } = await library.approve(reviewer, version.id, { acknowledgeWarnings: true, reviewNote: "Checked against WHO 2023", reviewDueMonths: 6 });
  expect(published).toMatchObject({ status: "PUBLISHED", reviewedBy: "Sara Khan" });
  expect(new Date(published.reviewDueAt) > new Date()).toBe(true);

  const active = await library.activeGuidelines();
  const g = active.find((x) => x.id === "uncomplicated-falciparum-malaria");
  expect(g.reviewStatus).toMatchObject({ reviewed: true, label: expect.stringMatching(/^Reviewed by Dr Sara Khan on \d{4}-\d{2}-\d{2}$/) });
});

test("a draft that fails the checks cannot be approved", async () => {
  draftGuideline.mockResolvedValue({ content: { ...malaria, sources: [] }, model: "m" });
  const { version } = await library.draftWithAi(doctor, { condition: "Malaria" });
  expect(version.validation.ok).toBe(false);
  await expect(library.approve(reviewer, version.id, { acknowledgeWarnings: true })).rejects.toMatchObject({ statusCode: 409, details: { code: "CHECKS_FAILED" } });
});

test("editing re-runs the checks; only drafts can be edited", async () => {
  draftGuideline.mockResolvedValue({ content: { ...malaria, sources: [] }, model: "m" });
  const { version } = await library.draftWithAi(doctor, { condition: "Malaria" });
  const { version: fixed } = await library.updateDraft(doctor, version.id, { content: malaria });
  expect(fixed.validation.ok).toBe(true);
  await library.approve(reviewer, version.id, { acknowledgeWarnings: true });
  await expect(library.updateDraft(doctor, version.id, { content: malaria })).rejects.toMatchObject({ statusCode: 409 });
});

test("rejecting needs a reason; a rejected draft is never used", async () => {
  const { version } = await library.draftWithAi(doctor, { condition: "Malaria" });
  await expect(library.reject(reviewer, version.id, { reviewNote: "" })).rejects.toThrow(/Say why/);
  const { version: rejected } = await library.reject(reviewer, version.id, { reviewNote: "Dose not per WHO" });
  expect(rejected.status).toBe("REJECTED");
  expect((await library.activeGuidelines()).some((g) => g.id === version.slug)).toBe(false);
});

test("a reviewed revision replaces the built-in guideline, and retiring it brings the built-in back", async () => {
  const { version } = await library.reviseExisting(doctor, "gout");
  expect(version).toMatchObject({ origin: "REVISION", slug: "gout", status: "DRAFT" });
  await expect(library.reviseExisting(doctor, "gout")).rejects.toMatchObject({ statusCode: 409 });

  await library.approve(reviewer, version.id, { acknowledgeWarnings: true });
  let gout = (await library.activeGuidelines()).filter((g) => g.id === "gout");
  expect(gout).toHaveLength(1);
  expect(gout[0].reviewStatus.reviewed).toBe(true);

  await library.retire(reviewer, version.id, { reviewNote: "Superseded by ACR update" });
  gout = (await library.activeGuidelines()).filter((g) => g.id === "gout");
  expect(gout[0].reviewStatus.reviewed).toBe(false);
  expect(gout[0]).toEqual(expect.objectContaining({ name: GUIDELINES.find((x) => x.id === "gout").name }));
});

test("publishing a new version retires the previous published one", async () => {
  const first = (await library.draftWithAi(doctor, { condition: "Malaria" })).version;
  await library.approve(reviewer, first.id, { acknowledgeWarnings: true });
  const second = (await library.draftWithAi(doctor, { condition: "Malaria" })).version;
  expect(second.version).toBe(2);
  await library.approve(reviewer, second.id, { acknowledgeWarnings: true });
  expect(mockRows.find((r) => r.id === first.id).status).toBe("RETIRED");
  expect((await library.activeGuidelines()).filter((g) => g.id === first.slug)).toHaveLength(1);
});

test("with GUIDELINE_SEPARATE_REVIEWER the drafter cannot approve their own draft", async () => {
  process.env.GUIDELINE_SEPARATE_REVIEWER = "true";
  try {
    const { version } = await library.draftWithAi(doctor, { condition: "Malaria" });
    await expect(library.approve(doctor, version.id, { acknowledgeWarnings: true })).rejects.toMatchObject({ statusCode: 403 });
    await expect(library.approve(reviewer, version.id, { acknowledgeWarnings: true })).resolves.toBeTruthy();
  } finally {
    delete process.env.GUIDELINE_SEPARATE_REVIEWER;
  }
});
