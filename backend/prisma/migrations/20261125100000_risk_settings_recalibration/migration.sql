-- CreateEnum
CREATE TYPE "RecalibrationStatus" AS ENUM ('PROPOSED', 'ACTIVE', 'RETIRED');

-- AlterTable
ALTER TABLE "RiskAssessment" ADD COLUMN     "settingsVersion" INTEGER;

-- CreateTable
CREATE TABLE "RiskSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "diabetesMediumFrom" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
    "diabetesHighFrom" DOUBLE PRECISION NOT NULL DEFAULT 0.6,
    "heartMediumFrom" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
    "heartHighFrom" DOUBLE PRECISION NOT NULL DEFAULT 0.6,
    "kidneyMediumFrom" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
    "kidneyHighFrom" DOUBLE PRECISION NOT NULL DEFAULT 0.6,
    "careGapIntervals" TEXT NOT NULL DEFAULT '{}',
    "followUpWindowDays" INTEGER NOT NULL DEFAULT 90,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskSettingsHistory" (
    "id" SERIAL NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "oldValues" TEXT NOT NULL,
    "newValues" TEXT NOT NULL,
    "changedById" INTEGER,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskSettingsHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskRecalibration" (
    "id" SERIAL NOT NULL,
    "condition" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "intercept" DOUBLE PRECISION NOT NULL,
    "slope" DOUBLE PRECISION NOT NULL,
    "nEvents" INTEGER NOT NULL,
    "nNonEvents" INTEGER NOT NULL,
    "details" TEXT NOT NULL,
    "status" "RecalibrationStatus" NOT NULL DEFAULT 'PROPOSED',
    "notes" TEXT,
    "fittedById" INTEGER,
    "fittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedById" INTEGER,
    "activatedAt" TIMESTAMP(3),
    "retiredById" INTEGER,
    "deactivatedAt" TIMESTAMP(3),

    CONSTRAINT "RiskRecalibration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RiskSettingsHistory_version_key" ON "RiskSettingsHistory"("version");

-- CreateIndex
CREATE INDEX "RiskRecalibration_condition_status_idx" ON "RiskRecalibration"("condition", "status");

-- AddForeignKey
ALTER TABLE "RiskSettings" ADD CONSTRAINT "RiskSettings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskSettingsHistory" ADD CONSTRAINT "RiskSettingsHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskRecalibration" ADD CONSTRAINT "RiskRecalibration_fittedById_fkey" FOREIGN KEY ("fittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskRecalibration" ADD CONSTRAINT "RiskRecalibration_activatedById_fkey" FOREIGN KEY ("activatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskRecalibration" ADD CONSTRAINT "RiskRecalibration_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- At most one ACTIVE recalibration per condition. Prisma cannot express a partial unique index, so it exists only here:
-- keep it when squashing or regenerating migrations.
CREATE UNIQUE INDEX "RiskRecalibration_one_active_per_condition" ON "RiskRecalibration"("condition") WHERE "status" = 'ACTIVE';
