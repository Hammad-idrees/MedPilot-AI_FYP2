const express = require("express");
const {
  requireAuth,
  requireSystemAdmin,
  requireRoles,
} = require("../middleware/authMiddleware");
const adminStatsController = require("../controllers/adminStatsController");
const prisma = require("../utils/prisma");

const router = express.Router();

// System admin dashboard stats
router.get("/stats", requireAuth, requireSystemAdmin, adminStatsController.getStats);

// Receptionist dashboard stats (same data shape)
router.get(
  "/receptionist-stats",
  requireAuth,
  requireRoles(["RECEPTIONIST", "SYSTEM_ADMIN"]),
  adminStatsController.getStats,
);

// System admin: list all patients (read-only overview)
router.get("/patients", requireAuth, requireSystemAdmin, async (req, res, next) => {
  try {
    const patients = await prisma.patient.findMany({
      select: {
        id: true,
        fullName: true,
        cnic: true,
        dateOfBirth: true,
        gender: true,
        bloodGroup: true,
        phoneNumber: true,
        weight: true,
        allergies: true,
        chronicDiseases: true,
        assignedDoctorId: true,
        assignedDoctor: { select: { id: true, fullName: true } },
        createdByReceptionist: { select: { id: true, fullName: true } },
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    res.json({ patients });
  } catch (err) {
    next(err);
  }
});

// System admin: patients registered per day (last 90 days)
router.get("/daily-registrations", requireAuth, requireSystemAdmin, async (req, res, next) => {
  try {
    const rows = await prisma.$queryRaw`
      SELECT
        TO_CHAR(DATE_TRUNC('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
        COUNT(*)::int AS count
      FROM "Patient"
      WHERE "createdAt" >= NOW() - INTERVAL '90 days'
      GROUP BY DATE_TRUNC('day', "createdAt" AT TIME ZONE 'UTC')
      ORDER BY DATE_TRUNC('day', "createdAt" AT TIME ZONE 'UTC') ASC
    `;
    res.json({ registrations: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

