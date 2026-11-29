-- CreateEnum
CREATE TYPE "FamilyHistoryDegree" AS ENUM ('NONE', 'SECOND_DEGREE', 'FIRST_DEGREE');

-- AlterTable: five nullable FINDRISC answers; null means not recorded, so existing rows stay valid
ALTER TABLE "RiskProfile"
    ADD COLUMN "familyHistoryDiabetesDegree" "FamilyHistoryDegree",
    ADD COLUMN "everOnBpMedication" BOOLEAN,
    ADD COLUMN "everHighGlucose" BOOLEAN,
    ADD COLUMN "activeThirtyMinDaily" BOOLEAN,
    ADD COLUMN "fruitVegDaily" BOOLEAN;
