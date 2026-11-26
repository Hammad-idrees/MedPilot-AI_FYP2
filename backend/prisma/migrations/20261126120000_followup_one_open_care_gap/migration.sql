-- At most one OPEN care-gap follow-up per patient and rule (sourceId holds the care-gap rule code).
--
-- The service already checks for an open follow-up before creating one and serialises requests inside one server
-- process, but two server processes could both pass the check and insert. This index makes the database refuse the
-- second insert (Prisma error P2002); careGapService catches it and returns the existing follow-up with created:false.
--
-- Written by hand because Prisma cannot express a partial unique index in schema.prisma (the same reason as
-- "RiskRecalibration_one_active_per_condition" in 20261125100000_risk_settings_recalibration): it exists only here.
-- Keep it when squashing or regenerating migrations. It has no schema.prisma counterpart, so `prisma migrate dev` may offer to drop it:
-- do not accept that.

-- Close duplicates an earlier version could have created in a race, keeping the oldest open one, so the index can be built.
-- (Closed, not deleted: they stay visible as CANCELLED. A database with no duplicates is untouched.)
UPDATE "FollowUp" AS f
SET "status" = 'CANCELLED'
WHERE f."sourceType" = 'careGap'
  AND f."status" = 'OPEN'
  AND EXISTS (
    SELECT 1
    FROM "FollowUp" AS older
    WHERE older."patientId" = f."patientId"
      AND older."sourceId" = f."sourceId"
      AND older."sourceType" = 'careGap'
      AND older."status" = 'OPEN'
      AND older."id" < f."id"
  );

CREATE UNIQUE INDEX "FollowUp_one_open_care_gap_per_rule"
  ON "FollowUp" ("patientId", "sourceId")
  WHERE "sourceType" = 'careGap' AND "status" = 'OPEN';
