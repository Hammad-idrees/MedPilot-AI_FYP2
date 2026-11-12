-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'LAB_ADMIN';
ALTER TYPE "Role" ADD VALUE 'RESEARCHER';
ALTER TYPE "Role" ADD VALUE 'STUDENT';

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false;

