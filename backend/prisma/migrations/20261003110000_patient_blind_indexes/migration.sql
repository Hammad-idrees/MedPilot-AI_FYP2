-- DropIndex
DROP INDEX "Patient_cnic_key";

-- DropIndex
DROP INDEX "Patient_fullName_idx";

-- DropIndex
DROP INDEX "Patient_phoneNumber_idx";

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "cnicHash" TEXT,
ADD COLUMN     "phoneHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Patient_cnicHash_key" ON "Patient"("cnicHash");

-- CreateIndex
CREATE INDEX "Patient_phoneHash_idx" ON "Patient"("phoneHash");

