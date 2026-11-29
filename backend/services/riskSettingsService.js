const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { AppError, ConflictError } = require("../utils/errors");
const { defaultSettings, applyChange, settingsSnapshot, BAND_CONDITIONS, BOUNDS, ADJUSTABLE_RULES } = require("../utils/riskThresholds");

const SETTINGS_ID = 1;
const HISTORY_LIMIT = 100;

const safeParse = (text, fallback) => {
  try {
    const value = text ? JSON.parse(text) : fallback;
    return value && typeof value === "object" ? value : fallback;
  } catch {
    return fallback;
  }
};

/** The settings object for a stored row; no row means the shipped defaults (version 0). */
function rowToSettings(row) {
  if (!row) return defaultSettings();
  return {
    version: row.version,
    bands: Object.fromEntries(BAND_CONDITIONS.map((key) => [key, { mediumFrom: row[`${key}MediumFrom`], highFrom: row[`${key}HighFrom`] }])),
    careGapIntervals: safeParse(row.careGapIntervals, {}),
    followUpWindowDays: row.followUpWindowDays,
    updatedAt: row.updatedAt,
    updatedById: row.updatedById,
  };
}

function settingsToColumns(settings) {
  return {
    ...Object.fromEntries(BAND_CONDITIONS.flatMap((key) => [[`${key}MediumFrom`, settings.bands[key].mediumFrom], [`${key}HighFrom`, settings.bands[key].highFrom]])),
    careGapIntervals: JSON.stringify(settings.careGapIntervals),
    followUpWindowDays: settings.followUpWindowDays,
  };
}

/** The active clinic settings. Read on every assessment, so a change applies to the next one without a restart. */
async function getSettings(client = prisma) {
  return rowToSettings(await client.riskSettings.findUnique({ where: { id: SETTINGS_ID } }));
}

/** What the screen needs to explain the limits: the bounds and the adjustable rules with their defaults. */
const limits = () => ({
  bands: { mediumFrom: BOUNDS.mediumFrom, highFrom: BOUNDS.highFrom, minGap: BOUNDS.minGap },
  careGapDays: BOUNDS.careGapDays,
  followUpWindowDays: BOUNDS.followUpWindowDays,
  reasonLength: BOUNDS.reason,
  careGapRules: Object.entries(ADJUSTABLE_RULES).map(([ruleId, defaultDays]) => ({
    ruleId,
    defaultDays,
    maxDays: Math.min(BOUNDS.careGapDays.max, defaultDays * BOUNDS.careGapDays.maxTimesDefault),
  })),
});

const validationError = (errors) => new AppError(errors.join("; "), 400, true, { errors: errors.map((message) => ({ field: "settings", message })) });

/**
 * Validates and saves a change, and keeps the old and new values with who, when and why. Admin only (enforced by the route).
 * @param {number} userId
 * @param {{reason: string, bands?: object, careGapIntervals?: object, followUpWindowDays?: number, expectedVersion?: number}} change
 */
async function updateSettings(userId, change) {
  const input = change && typeof change === "object" ? change : {};
  const saved = await prisma
    .$transaction(async (tx) => {
      const current = await getSettings(tx);
      if (input.expectedVersion !== undefined && input.expectedVersion !== current.version) {
        throw new ConflictError("The settings changed since you opened them. Reload and try again.");
      }
      const { errors, settings } = applyChange(current, input);
      if (errors.length) throw validationError(errors);

      const version = current.version + 1;
      const row = await tx.riskSettings.upsert({
        where: { id: SETTINGS_ID },
        create: { id: SETTINGS_ID, ...settingsToColumns(settings), version, updatedById: userId },
        update: { ...settingsToColumns(settings), version, updatedById: userId },
      });
      await tx.riskSettingsHistory.create({
        data: {
          version,
          reason: input.reason.trim(),
          oldValues: JSON.stringify(settingsSnapshot(current)),
          newValues: JSON.stringify(settingsSnapshot(settings)),
          changedById: userId,
        },
      });
      return rowToSettings(row);
    })
    .catch((error) => {
      // two administrators saving at the same instant: the second insert of the same version is refused
      if (error?.code === "P2002") throw new ConflictError("The settings changed since you opened them. Reload and try again.");
      throw error;
    });
  logger.info("Risk settings changed", { version: saved.version, userId });
  return saved;
}

/** Every change, newest first: who, when, why, and the values before and after. */
async function history(limit = HISTORY_LIMIT) {
  const rows = await prisma.riskSettingsHistory.findMany({
    orderBy: { version: "desc" },
    take: Math.min(Math.max(1, limit), HISTORY_LIMIT),
    include: { changedBy: { select: { id: true, fullName: true } } },
  });
  return rows.map((row) => ({
    version: row.version,
    changedAt: row.changedAt,
    changedBy: row.changedBy ? { id: row.changedBy.id, fullName: row.changedBy.fullName } : null,
    reason: row.reason,
    oldValues: safeParse(row.oldValues, {}),
    newValues: safeParse(row.newValues, {}),
  }));
}

/** Settings plus the bounds, as the API returns them. */
async function settingsView() {
  return { ...(await getSettings()), limits: limits() };
}

module.exports = { getSettings, updateSettings, history, settingsView, rowToSettings };
