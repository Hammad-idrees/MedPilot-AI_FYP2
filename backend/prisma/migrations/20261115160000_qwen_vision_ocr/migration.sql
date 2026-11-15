ALTER TABLE "LabDocument" RENAME COLUMN "aiMode" TO "ocrEngine";
ALTER TABLE "LabDocument" RENAME COLUMN "aiModel" TO "visionModel";
ALTER TABLE "LabDocument" DROP COLUMN "aiSummary";
ALTER TABLE "LabDocument" ADD COLUMN "fallbackReason" TEXT;
ALTER TABLE "LabDocument" ADD COLUMN "crossCheckStatus" TEXT;
ALTER TABLE "LabDocument" ADD COLUMN "crossCheckReason" TEXT;

-- Old values compared OCR against Claude; they are not valid Paddle-vs-vision comparisons.
ALTER TABLE "LabDocumentResult"
  DROP COLUMN "aiCheck",
  DROP COLUMN "aiValue",
  ADD COLUMN "crossCheck" TEXT,
  ADD COLUMN "ocrValue" TEXT;

UPDATE "LabDocument" SET "ocrEngine" = NULL, "visionModel" = NULL;
UPDATE "LabDocumentResult" SET "source" = NULL WHERE "source" = 'ai';
