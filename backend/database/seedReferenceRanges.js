const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { REFERENCE_RANGES } = require("../data/referenceRanges");

// The table is system-owned reference data, so it is replaced wholesale.
async function seedReferenceRanges() {
  await prisma.$transaction([
    prisma.referenceRange.deleteMany(),
    prisma.referenceRange.createMany({ data: REFERENCE_RANGES }),
  ]);
  logger.info("Reference ranges seeded", { count: REFERENCE_RANGES.length });
}

module.exports = { seedReferenceRanges };
