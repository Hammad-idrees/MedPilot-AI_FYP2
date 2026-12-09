-- CreateTable
CREATE TABLE "OutbreakSnapshot" (
    "id" SERIAL NOT NULL,
    "city" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "sources" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutbreakSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutbreakSnapshot_city_createdAt_idx" ON "OutbreakSnapshot"("city", "createdAt");
