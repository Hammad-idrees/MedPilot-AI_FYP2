-- CreateEnum
CREATE TYPE "Role" AS ENUM ('DOCTOR', 'RECEPTIONIST', 'SYSTEM_ADMIN');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "hospital" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "doctorProfileId" INTEGER,
    "receptionistProfileId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoctorProfile" (
    "id" SERIAL NOT NULL,
    "specialization" TEXT NOT NULL,
    "licenceNumber" TEXT NOT NULL,

    CONSTRAINT "DoctorProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceptionistProfile" (
    "id" SERIAL NOT NULL,

    CONSTRAINT "ReceptionistProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_doctorProfileId_key" ON "User"("doctorProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "User_receptionistProfileId_key" ON "User"("receptionistProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "DoctorProfile_licenceNumber_key" ON "DoctorProfile"("licenceNumber");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_doctorProfileId_fkey" FOREIGN KEY ("doctorProfileId") REFERENCES "DoctorProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_receptionistProfileId_fkey" FOREIGN KEY ("receptionistProfileId") REFERENCES "ReceptionistProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
