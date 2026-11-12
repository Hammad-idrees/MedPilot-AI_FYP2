-- CreateEnum
CREATE TYPE "LabDocumentStatus" AS ENUM ('PENDING_REVIEW', 'VERIFIED');

-- CreateEnum
CREATE TYPE "LabDocumentFlag" AS ENUM ('NORMAL', 'LOW', 'HIGH', 'UNKNOWN');

-- CreateTable
CREATE TABLE "LabDocument" (
    "id" SERIAL NOT NULL,
    "patientId" INTEGER NOT NULL,
    "uploadedById" INTEGER NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "storedFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "reportType" TEXT,
    "labName" TEXT,
    "reportDate" TEXT,
    "referringPhysician" TEXT,
    "ocrConfidence" DOUBLE PRECISION,
    "ocrSource" TEXT,
    "rawText" TEXT,
    "status" "LabDocumentStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabDocumentResult" (
    "id" SERIAL NOT NULL,
    "labDocumentId" INTEGER NOT NULL,
    "patientId" INTEGER NOT NULL,
    "testCode" TEXT,
    "testName" TEXT NOT NULL,
    "valueText" TEXT NOT NULL,
    "value" DOUBLE PRECISION,
    "unit" TEXT,
    "referenceRange" TEXT,
    "refLow" DOUBLE PRECISION,
    "refHigh" DOUBLE PRECISION,
    "flag" "LabDocumentFlag" NOT NULL DEFAULT 'UNKNOWN',
    "confidence" DOUBLE PRECISION,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabDocumentResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LabDocument_patientId_status_idx" ON "LabDocument"("patientId", "status");

-- CreateIndex
CREATE INDEX "LabDocumentResult_patientId_testCode_idx" ON "LabDocumentResult"("patientId", "testCode");

-- AddForeignKey
ALTER TABLE "LabDocument" ADD CONSTRAINT "LabDocument_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabDocument" ADD CONSTRAINT "LabDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabDocumentResult" ADD CONSTRAINT "LabDocumentResult_labDocumentId_fkey" FOREIGN KEY ("labDocumentId") REFERENCES "LabDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabDocumentResult" ADD CONSTRAINT "LabDocumentResult_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
