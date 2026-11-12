-- CreateEnum
CREATE TYPE "GuidelineStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REJECTED', 'RETIRED');

-- CreateEnum
CREATE TYPE "GuidelineOrigin" AS ENUM ('AI', 'REVISION');

-- CreateTable
CREATE TABLE "GuidelineVersion" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "GuidelineStatus" NOT NULL DEFAULT 'DRAFT',
    "origin" "GuidelineOrigin" NOT NULL,
    "name" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "validation" JSONB NOT NULL,
    "aiModel" TEXT,
    "requestNote" TEXT,
    "draftedById" INTEGER NOT NULL,
    "reviewedById" INTEGER,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "reviewDueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuidelineVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GuidelineVersion_slug_version_key" ON "GuidelineVersion"("slug", "version");

-- CreateIndex
CREATE INDEX "GuidelineVersion_status_idx" ON "GuidelineVersion"("status");

-- AddForeignKey
ALTER TABLE "GuidelineVersion" ADD CONSTRAINT "GuidelineVersion_draftedById_fkey" FOREIGN KEY ("draftedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuidelineVersion" ADD CONSTRAINT "GuidelineVersion_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
