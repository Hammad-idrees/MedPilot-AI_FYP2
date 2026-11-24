const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { AppError, ConflictError, NotFoundError, ValidationError } = require("../utils/errors");
const { proposeRecalibration, eligibility } = require("../utils/riskRecalibration");
const { isUsableAdjustment } = require("../utils/riskAdjustment");
const { UNSUPPORTED_REASON, OUTCOME_CAVEAT } = require("../utils/riskOutcomes");
const { loadSamples } = require("./riskOutcomeService");

const MODEL_CONDITIONS = ["diabetes", "heart", "kidney"];
const RECENT_RETIRED = 5;
const MAX_NOTES = 500;

const safeParse = (text) => {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
};

const view = (row) => ({
  id: row.id,
  condition: row.condition,
  kind: row.kind,
  intercept: row.intercept,
  slope: row.slope,
  nEvents: row.nEvents,
  nNonEvents: row.nNonEvents,
  status: row.status,
  notes: row.notes,
  fittedAt: row.fittedAt,
  fittedById: row.fittedById,
  activatedAt: row.activatedAt,
  activatedById: row.activatedById,
  deactivatedAt: row.deactivatedAt,
  ...safeParse(row.details),
});

/**
 * The ACTIVE recalibration per condition, in the form the assessment uses. Read on every assessment.
 * @returns {Promise<Object<string, {id: number, kind: string, intercept: number, slope: number}>>}
 */
async function activeByCondition() {
  const rows = await prisma.riskRecalibration.findMany({ where: { status: "ACTIVE" }, select: { id: true, condition: true, kind: true, intercept: true, slope: true } });
  return Object.fromEntries(rows.filter(isUsableAdjustment).map((r) => [r.condition, { id: r.id, kind: r.kind, intercept: r.intercept, slope: r.slope }]));
}

function assertModelCondition(condition) {
  if (!MODEL_CONDITIONS.includes(condition)) throw new ValidationError(`condition must be one of ${MODEL_CONDITIONS.join(", ")}`);
  if (UNSUPPORTED_REASON[condition]) throw new ValidationError(UNSUPPORTED_REASON[condition]);
}

/**
 * Fits a proposal for one condition from the clinic's shadow outcomes and stores it as PROPOSED, replacing any earlier
 * unused proposal. When the data are too few it returns the reason and stores nothing.
 */
async function propose(userId, { condition, kind } = {}, now = new Date()) {
  assertModelCondition(condition);
  const { samples, settings } = await loadSamples(condition, {}, now);
  const fit = proposeRecalibration(samples, { kind });
  if (!fit.ok) return { proposed: false, condition, reason: fit.reason, eligibility: fit.eligibility };

  const details = {
    interval: fit.interval,
    apparent: fit.apparent,
    crossValidated: fit.crossValidated,
    followUpWindowDays: settings.followUpWindowDays,
    settingsVersion: settings.version,
    appliesTo: "the model's own probability only; guideline and published-score categories are not changed",
    outcomeCaveat: OUTCOME_CAVEAT,
    note: "Before and after figures marked apparent use the same patients the adjustment was fitted on and are optimistic; the cross-validated figures fit on some patients and score others.",
  };
  const row = await prisma.$transaction(async (tx) => {
    await tx.riskRecalibration.updateMany({
      where: { condition, status: "PROPOSED" },
      data: { status: "RETIRED", deactivatedAt: now, retiredById: userId, notes: "Superseded by a newer proposal" },
    });
    return tx.riskRecalibration.create({
      data: {
        condition,
        kind: fit.kind,
        intercept: fit.intercept,
        slope: fit.slope,
        nEvents: fit.counts.confirmed,
        nNonEvents: fit.counts.notConfirmed,
        details: JSON.stringify(details),
        fittedById: userId,
        fittedAt: now,
      },
    });
  });
  logger.info("Risk recalibration proposed", { id: row.id, condition, kind: fit.kind, userId });
  return { proposed: true, condition, recalibration: view(row) };
}

const mapUniqueConflict = (error) => {
  if (error?.code === "P2002") throw new ConflictError("Another recalibration for this condition was activated at the same time. Reload and try again.");
  throw error;
};

async function loadRow(tx, id) {
  const row = await tx.riskRecalibration.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Recalibration not found");
  return row;
}

/**
 * Makes a PROPOSED recalibration the ACTIVE one for its condition and retires the one it replaces, in one transaction.
 * Needs an explicit `confirm: true`: from the next assessment onwards doctors see adjusted scores.
 */
async function activate(userId, id, { confirm } = {}, now = new Date()) {
  if (confirm !== true) throw new ValidationError("Activation needs confirm: true. It changes the scores doctors see from the next assessment.");
  return prisma
    .$transaction(async (tx) => {
      const row = await loadRow(tx, id);
      if (row.status === "ACTIVE") throw new ConflictError("This recalibration is already active");
      if (row.status === "RETIRED") throw new ConflictError("This recalibration was retired. Propose a new one.");
      if (!isUsableAdjustment(row)) throw new AppError("This recalibration holds values that cannot be applied safely", 422);

      await tx.riskRecalibration.updateMany({
        where: { condition: row.condition, status: "ACTIVE" },
        data: { status: "RETIRED", deactivatedAt: now, retiredById: userId, notes: `Replaced by recalibration ${row.id}` },
      });
      return tx.riskRecalibration.update({ where: { id }, data: { status: "ACTIVE", activatedAt: now, activatedById: userId } });
    })
    .then((row) => {
      logger.info("Risk recalibration activated", { id: row.id, condition: row.condition, userId });
      return view(row);
    })
    .catch(mapUniqueConflict);
}

/** Retires an ACTIVE recalibration (scores return to the model's own values) or discards a PROPOSED one. */
async function retire(userId, id, { notes } = {}, now = new Date()) {
  const reason = typeof notes === "string" ? notes.trim().slice(0, MAX_NOTES) : "";
  const row = await prisma.$transaction(async (tx) => {
    const current = await loadRow(tx, id);
    if (current.status === "RETIRED") throw new ConflictError("This recalibration is already retired");
    return tx.riskRecalibration.update({
      where: { id },
      data: { status: "RETIRED", deactivatedAt: now, retiredById: userId, notes: reason || (current.status === "ACTIVE" ? "Retired" : "Discarded") },
    });
  });
  logger.info("Risk recalibration retired", { id: row.id, condition: row.condition, userId });
  return view(row);
}

/** Per model condition: what is active, the latest proposal, recent retirements and what the data allow right now. */
async function status(now = new Date()) {
  const [rows, outcomes] = await Promise.all([
    prisma.riskRecalibration.findMany({ orderBy: { id: "desc" } }),
    Promise.all(MODEL_CONDITIONS.map(async (condition) => [condition, UNSUPPORTED_REASON[condition] ? null : await loadSamples(condition, {}, now)])),
  ]);
  const byOutcome = new Map(outcomes);
  return {
    asOf: now.toISOString(),
    conditions: MODEL_CONDITIONS.map((condition) => {
      const mine = rows.filter((r) => r.condition === condition);
      const loaded = byOutcome.get(condition);
      const confirmed = loaded ? loaded.samples.filter((s) => s.y === 1).length : 0;
      const proposed = mine.find((r) => r.status === "PROPOSED");
      return {
        condition,
        supported: Boolean(loaded),
        reason: loaded ? null : UNSUPPORTED_REASON[condition],
        eligibility: loaded ? eligibility(confirmed, loaded.samples.length - confirmed) : null,
        active: mine.find((r) => r.status === "ACTIVE") ? view(mine.find((r) => r.status === "ACTIVE")) : null,
        proposed: proposed ? view(proposed) : null,
        recentlyRetired: mine.filter((r) => r.status === "RETIRED").slice(0, RECENT_RETIRED).map(view),
      };
    }),
  };
}

module.exports = { activeByCondition, propose, activate, retire, status };
