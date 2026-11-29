-- CreateEnum
CREATE TYPE "SmokingStatus" AS ENUM ('NEVER', 'FORMER', 'CURRENT');

-- CreateEnum
CREATE TYPE "FamilyHistoryDiabetes" AS ENUM ('NONE', 'ONE_PARENT', 'BOTH_PARENTS');

-- CreateEnum
CREATE TYPE "PhysicalActivity" AS ENUM ('VIGOROUS', 'MODERATE', 'MILD', 'SEDENTARY');

-- CreateTable
CREATE TABLE "RiskProfile" (
    "id" SERIAL NOT NULL,
    "patientId" INTEGER NOT NULL,
    "smokingStatus" "SmokingStatus",
    "familyHistoryDiabetes" "FamilyHistoryDiabetes",
    "familyHistoryPrematureCvd" BOOLEAN,
    "waistCm" DOUBLE PRECISION,
    "physicalActivity" "PhysicalActivity",
    "onBpTreatment" BOOLEAN,
    "hasDiabetes" BOOLEAN,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RiskProfile_patientId_key" ON "RiskProfile"("patientId");

-- AddForeignKey
ALTER TABLE "RiskProfile" ADD CONSTRAINT "RiskProfile_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskProfile" ADD CONSTRAINT "RiskProfile_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

