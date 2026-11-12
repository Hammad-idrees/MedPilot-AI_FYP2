-- AlterTable
ALTER TABLE "LabDocument" ADD COLUMN     "aiMode" TEXT,
ADD COLUMN     "aiModel" TEXT,
ADD COLUMN     "aiSummary" TEXT;

-- AlterTable
ALTER TABLE "LabDocumentResult" ADD COLUMN     "aiCheck" TEXT,
ADD COLUMN     "aiValue" TEXT,
ADD COLUMN     "source" TEXT;
