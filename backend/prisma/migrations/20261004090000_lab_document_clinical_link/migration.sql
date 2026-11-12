-- AlterTable
ALTER TABLE "LabDocument" ADD COLUMN     "clinicalReportId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "LabDocument_clinicalReportId_key" ON "LabDocument"("clinicalReportId");

-- AddForeignKey
ALTER TABLE "LabDocument" ADD CONSTRAINT "LabDocument_clinicalReportId_fkey" FOREIGN KEY ("clinicalReportId") REFERENCES "LabReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

