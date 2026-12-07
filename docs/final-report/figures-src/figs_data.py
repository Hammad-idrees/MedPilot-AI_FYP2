from dg import *
from figs_structure import classbox, mid  # noqa  (re-runs figs_structure once; harmless)


def rel(c, b1, s1, b2, s2, m1="", m2="", dashed=False, o1=(0, 0), o2=(0, 0)):
    p, q = mid(b1, s1), mid(b2, s2)
    p = (p[0] + o1[0], p[1] + o1[1])
    q = (q[0] + o2[0], q[1] + o2[1])
    c.line(p, q, dashed=dashed, color=EDGE, lw=0.8, zorder=1)
    for pt, other, m in ((p, q, m1), (q, p, m2)):
        if m:
            dx = other[0] - pt[0]
            dy = other[1] - pt[1]
            n = max((dx * dx + dy * dy) ** 0.5, 1)
            c.text(pt[0] + dx / n * 15 + (7 if abs(dx) < abs(dy) else 0), pt[1] + dy / n * 15, m, fs=6, bg=WHITE)


# ---------------------------------------------------------------------------------------------------------
# Domain model 1: patient-centred
# ---------------------------------------------------------------------------------------------------------
W, H = 690, 640
c = Canvas(W, H)
P = classbox(c, 270, 408, 150, "Patient", ["fullName*", "dateOfBirth", "gender", "phoneNumber*  cnic*", "bloodGroup", "weight  heightCm",
                                           "allergies*", "chronicDiseases*", "currentMedications*", "isDemo"], C_USER)
top = {}
top["dx"] = classbox(c, 10, 625, 150, "DiagnosisReport", ["chiefComplaint*", "symptomsText*", "differentials*", "urgentFlags*", "notes*"])
top["rx"] = classbox(c, 180, 625, 150, "PrescriptionRecord", ["drugs*", "notes*", "safetyReview*"])
top["xr"] = classbox(c, 350, 625, 150, "XrayReport", ["findings*", "pathologyScores*", "imageName*"])
top["ra"] = classbox(c, 520, 625, 160, "RiskAssessment", ["inputs*", "results*", "modelVersion", "topCategory", "settingsVersion", "performedById?"])
for k in ("dx", "rx", "xr", "ra"):
    pass
U = classbox(c, 10, 420, 140, "User", ["fullName, email", "role (7 values)", "hospital"], C_USER)
RP = classbox(c, 520, 500, 160, "RiskProfile", ["smokingStatus?", "waistCm?  physicalActivity?", "familyHistory...?", "hasDiabetes?  onBpTreatment?", "FINDRISC answers?"])
AL = classbox(c, 520, 412, 160, "Alert", ["type, severity", "message*", "dedupeKey  occurrences", "acknowledgedAt  resolvedAt"])
FU = classbox(c, 520, 335, 160, "FollowUp", ["task*", "dueDate  status", "overdueAlertedAt"])
V = classbox(c, 10, 255, 150, "Vitals", ["systolicBp  diastolicBp", "heartRate  spo2", "temperatureC", "glucoseMgDl  weightKg", "recordedAt"])
LR = classbox(c, 180, 255, 150, "LabReport", ["reportDate", "source: MANUAL | OCR", "labName*  notes*"])
LD = classbox(c, 350, 255, 150, "LabDocument", ["status: PENDING_REVIEW |", "  VERIFIED", "ocrEngine  visionModel", "rawText*  (file encrypted)"])
VI = classbox(c, 520, 255, 160, "Visit", ["visitDate", "summary*  plan*"])
RR = classbox(c, 10, 130, 150, "ReferenceRange", ["testCode, sex, ageMin..Max", "low, high", "criticalLow, criticalHigh"], C_DATA)
LS = classbox(c, 180, 130, 150, "LabResult", ["testCode, value, unit", "refLow, refHigh", "flag (6 values)"])
LDR = classbox(c, 350, 130, 150, "LabDocumentResult", ["testName, valueText", "value, unit, flag", "confidence, crossCheck"])

rel(c, P, "t", top["dx"], "b", "1", "*", o1=(-60, 0))
rel(c, P, "t", top["rx"], "b", "1", "*", o1=(-20, 0))
rel(c, P, "t", top["xr"], "b", "1", "*", o1=(20, 0))
rel(c, P, "t", top["ra"], "b", "1", "*", o1=(60, 0), o2=(-75, 0))
rel(c, U, "r", P, "l", "0..1", "*")
c.text(80, 352, "assigned doctor,\nregistering receptionist", fs=5.8, italic=True)
rel(c, P, "r", RP, "l", "1", "0..1", o1=(0, 30))
rel(c, P, "r", AL, "l", "1", "*")
rel(c, P, "r", FU, "l", "1", "*", o1=(0, -30))
rel(c, P, "b", V, "t", "1", "*", o1=(-60, 0))
rel(c, P, "b", LR, "t", "1", "*", o1=(-20, 0))
rel(c, P, "b", LD, "t", "1", "*", o1=(20, 0))
rel(c, P, "b", VI, "t", "1", "*", o1=(60, 0))
rel(c, LR, "b", LS, "t", "1", "*")
rel(c, LD, "b", LDR, "t", "1", "*")
rel(c, LD, "l", LR, "r", "0..1", "", dashed=True)
rel(c, LS, "l", RR, "r", "", "", dashed=True)
c.text(250, 62, "flag is computed from the range for the patient's age and sex", fs=5.8, italic=True)
c.text(345, 20, "* encrypted at rest (AES-256-GCM).  ? optional.  Dashed: link by test code or by verification, not a foreign key chain.", fs=6.2, italic=True)
c.save("domain_model_patient")

# ---------------------------------------------------------------------------------------------------------
# Domain model 2: access, security, configuration
# ---------------------------------------------------------------------------------------------------------
W, H = 690, 520
c = Canvas(W, H)
U = classbox(c, 250, 500, 190, "User", ["fullName, email, phoneNumber", "password (bcrypt hash)", "hospital", "role: DOCTOR | RECEPTIONIST |", "  NURSE | SYSTEM_ADMIN | LAB_ADMIN", "  | RESEARCHER | STUDENT"], C_USER)
DP = classbox(c, 10, 500, 150, "DoctorProfile", ["specialization", "licenceNumber (unique)"])
RPf = classbox(c, 10, 440, 150, "ReceptionistProfile", ["(no attributes)"])
NL = classbox(c, 520, 500, 160, "NurseDoctorLink", ["nurseId, doctorId (key)", "counts only while the user", "is still a NURSE"], C_WARN)
S = classbox(c, 10, 330, 160, "Session", ["id (uuid), expiresAt, revokedAt", "refreshHash (SHA-256)", "previousHash (reuse check)", "ip, userAgent, lastUsedAt"], C_DATA)
LF = classbox(c, 190, 330, 160, "LoginFailure", ["count, lockedUntil", "unique (userId, ip)"], C_DATA)
AU = classbox(c, 370, 330, 160, "AuditLog", ["userId?, userRole?, action", "method, route pattern,", "statusCode, entity, patientId?", "ip, userAgent, createdAt"], C_DATA)
RS = classbox(c, 10, 190, 170, "RiskSettings (one row)", ["bands per condition", "careGapIntervals, followUpWindow", "version", "changedBy -> User"], C_INFRA)
RH = classbox(c, 200, 190, 160, "RiskSettingsHistory", ["version, reason", "oldValues, newValues", "changedBy -> User"], C_INFRA)
RC = classbox(c, 380, 190, 150, "RiskRecalibration", ["condition, kind", "intercept, slope", "nEvents, nNonEvents", "status: PROPOSED |", "  ACTIVE | RETIRED", "fittedBy, activatedBy,", "  retiredBy -> User"], C_INFRA)
GV = classbox(c, 550, 330, 130, "GuidelineVersion", ["slug, version", "status: DRAFT |", "  PUBLISHED | REJECTED |", "  RETIRED", "content (json), validation"], C_INFRA)

rel(c, U, "l", DP, "r", "1", "0..1")
rel(c, U, "l", RPf, "r", "1", "0..1")
rel(c, U, "r", NL, "l", "1", "*")
c.text(480, 512, "both are Users", fs=5.8, italic=True)
rel(c, U, "b", S, "t", "1", "*", o1=(-55, 0))
rel(c, U, "b", LF, "t", "1", "*", o1=(-5, 0))
rel(c, U, "b", AU, "t", "0..1", "*", o1=(45, 0))
rel(c, U, "r", GV, "t", "1", "*")
c.text(588, 388, "drafted by,\nreviewed by", fs=5.8, italic=True)
rel(c, RS, "r", RH, "l", "1", "*")
c.text(345, 80, "RiskSettings, RiskSettingsHistory and RiskRecalibration each record the User who changed them (an attribute pointing to User, not drawn as a line).", fs=6.0, italic=True)
c.text(345, 22, "Mid-I showed Doctor and LabAdmin as subtypes; the build keeps one User table with a role and a profile table for doctors and receptionists.", fs=6.0, italic=True)
c.save("domain_model_access")

# ---------------------------------------------------------------------------------------------------------
# Context diagram (DFD level 0)
# ---------------------------------------------------------------------------------------------------------
W, H = 650, 330
c = Canvas(W, H)
c.box(10, 105, 130, 120, "Clinic staff\n(doctor, nurse,\nreceptionist,\nadministrators,\nresearcher,\nstudent)", fc=C_USER, fs=6.8)
c.ellipse(325, 165, 190, 130, "MedPilot AI\n(web application,\nmodel services,\ndatabase)", fc=C_APP, fs=8)
c.box(510, 195, 130, 100, "Public and optional\nservices: openFDA,\nPubMed, Claude API,\nMedGemma, AWS KMS", fc=C_EXT, fs=6.6)
c.box(510, 30, 130, 70, "Documents and images\n(lab reports, chest\nX-rays)", fc=C_EXT, fs=6.6)
c.arrow((140, 200), (240, 190), label="credentials, patient data,\nvitals, labs, symptoms,\nprescriptions", fs=6, loff=(-4, 24))
c.arrow((242, 140), (140, 130), label="diagnosis, risk, safety\nflags, alerts, PDFs", fs=6, loff=(0, -24))
c.arrow((510, 100), (415, 140), label="scans, X-ray\nimages", fs=6, loff=(10, 6))
c.arrow((415, 190), (510, 235), both=True, label="drug name, search terms,\nde-identified text, keys", fs=6, loff=(0, 22))
c.save("dfd_context")
