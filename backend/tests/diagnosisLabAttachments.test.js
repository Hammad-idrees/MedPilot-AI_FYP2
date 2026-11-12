// The doctor chooses which lab reports go to the diagnosis model: none, one or several.
// Prisma is mocked (the real client would also read backend/.env), and no model is called here.
jest.mock("../utils/prisma", () => ({
  vitals: { findFirst: jest.fn() },
  labReport: { count: jest.fn() },
  labResult: { findMany: jest.fn(), count: jest.fn() },
}));

const prisma = require("../utils/prisma");
const { gatherClinicalContext } = require("../services/clinicalDecisionSupportService");

const PATIENTS_REPORTS = [11, 12];
const result = (testCode, flag, daysOld) => ({
  testCode,
  testName: testCode,
  value: 1,
  unit: "u",
  refLow: 0,
  refHigh: 2,
  flag,
  labReport: { reportDate: new Date(Date.now() - daysOld * 86400000) },
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.vitals.findFirst.mockResolvedValue(null);
  prisma.labResult.count.mockResolvedValue(6);
  prisma.labReport.count.mockImplementation(async ({ where }) => where.id.in.filter((id) => PATIENTS_REPORTS.includes(id)).length);
  prisma.labResult.findMany.mockResolvedValue([
    result("HGB", "NORMAL", 0),
    result("PLT", "LOW", 0),
    result("HGB", "LOW", 9), // an older value of a test already present
  ]);
});

test("no report attached: no lab result is read or sent", async () => {
  const ctx = await gatherClinicalContext(5);
  expect(ctx).toMatchObject({ labs: [], labReportsAttached: 0, labsNotSent: 6 });
  expect(prisma.labResult.findMany).not.toHaveBeenCalled();
});

test("attached reports: the latest value of each test, abnormal first, read only from those reports", async () => {
  const ctx = await gatherClinicalContext(5, { labReportIds: [11, 12, 12] });
  expect(ctx.labReportsAttached).toBe(2);
  expect(ctx.labs.map((l) => `${l.testName}:${l.flag}`)).toEqual(["PLT:LOW", "HGB:NORMAL"]);
  expect(ctx.labsNotSent).toBe(4);
  expect(prisma.labReport.count).toHaveBeenCalledWith({ where: { id: { in: [11, 12] }, patientId: 5 } });
  expect(prisma.labResult.findMany.mock.calls[0][0].where).toEqual({ labReportId: { in: [11, 12] } });
});

test("a report that is not this patient's rejects the request before any result is read", async () => {
  await expect(gatherClinicalContext(5, { labReportIds: [11, 99] })).rejects.toThrow("do not belong to this patient");
  expect(prisma.labResult.findMany).not.toHaveBeenCalled();
});
