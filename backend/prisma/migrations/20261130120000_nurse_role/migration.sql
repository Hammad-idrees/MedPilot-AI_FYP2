-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'NURSE';

-- AlterTable
ALTER TABLE "RiskAssessment" ADD COLUMN     "performedById" INTEGER;

-- CreateTable
CREATE TABLE "NurseDoctorLink" (
    "nurseId" INTEGER NOT NULL,
    "doctorId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NurseDoctorLink_pkey" PRIMARY KEY ("nurseId","doctorId")
);

-- CreateIndex
CREATE INDEX "NurseDoctorLink_doctorId_idx" ON "NurseDoctorLink"("doctorId");

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NurseDoctorLink" ADD CONSTRAINT "NurseDoctorLink_nurseId_fkey" FOREIGN KEY ("nurseId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NurseDoctorLink" ADD CONSTRAINT "NurseDoctorLink_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

