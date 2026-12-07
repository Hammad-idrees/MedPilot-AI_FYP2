from dg import *

LH = 9.2  # line height of class-box text


def classbox(cv, x, ytop, w, title, lines, fc=C_APP, fs=6.3, stereo=None):
    """UML class box. (x, ytop) is top-left. Returns (x, ybottom, w, h)."""
    h = 15 + LH * len(lines) + 5
    if stereo:
        h += 8
    y = ytop - h
    cv.box(x, y, w, h, "", fc=fc, round_=2, lw=0.8)
    ty = ytop - 8
    if stereo:
        cv.text(x + w / 2, ty, stereo, fs=fs - 0.8, italic=True)
        ty -= 8
    cv.text(x + w / 2, ty, title, fs=fs + 0.3, bold=True)
    cv.line((x, ty - 7), (x + w, ty - 7), color=EDGE, lw=0.6, zorder=3)
    for i, ln in enumerate(lines):
        cv.text(x + 4, ty - 15 - LH * i, ln, fs=fs, ha="left")
    return (x, y, w, h)


def mid(b, side):
    x, y, w, h = b
    return {"l": (x, y + h / 2), "r": (x + w, y + h / 2), "t": (x + w / 2, y + h), "b": (x + w / 2, y)}[side]


# ---------------------------------------------------------------------------------------------------------
# Architecture pattern: layers
# ---------------------------------------------------------------------------------------------------------
W, H = 650, 560
c = Canvas(W, H)
bands = [
    (440, 100, "Presentation tier", C_USER,
     [("React 19 SPA", 20, 150), ("Role-gated routes\n(30 routes, 7 roles)", 180, 140),
      ("Recharts charts,\nPDF export (jsPDF)", 330, 140), ("nginx: static files,\nCSP, /api proxy", 480, 150)]),
    (330, 100, "Application tier (Express 5 API)", C_APP,
     [("Middleware: rate limit,\nJWT, role check, audit", 20, 150), ("Routes + validators\n(express-validator)", 180, 140),
      ("Controllers", 330, 100), ("Services: patients, labs, alerts,\nrisk, medication safety, ...", 440, 190)]),
    (220, 100, "Rules and knowledge (pure functions and tables in the API)", C_DATA,
     [("Lab flagging,\nlab-pattern rules", 20, 140), ("Drug rules: 159 interactions,\n50 dosed drugs", 170, 150),
      ("26 treatment guidelines,\nguideline library", 330, 140), ("Published scores,\ncare-gap rules", 480, 150)]),
    (110, 100, "Model services (Python, FastAPI, one container each)", C_AI,
     [("ai-engine: risk models,\ndiagnosis models 1 and 2", 20, 190), ("ocr-service: reader,\nparser, plausibility", 220, 190),
      ("xray-service:\nDenseNet-121, Grad-CAM", 420, 210)]),
    (10, 90, "Data tier", C_INFRA,
     [("PostgreSQL 16:\n26 models, 31 encrypted columns", 20, 220), ("Encrypted lab\nfile volume", 260, 130),
      ("Backups\n(pg_dump)", 400, 100), ("Key provider:\nenvironment or AWS KMS", 510, 130)]),
]
for y, h, title, fc, boxes in bands:
    c.group(8, y, 634, h, title, fc=fc, ec="#90A4AE", ls="-")
    for text, bx, bw in boxes:
        c.box(bx + 4, y + 10, bw, h - 38, text, fc=WHITE, fs=6.6)
for y0, y1 in ((440, 430), (330, 320), (220, 210), (110, 100)):
    pass
c.arrow((325, 440), (325, 430), both=True)
c.arrow((325, 330), (325, 320), both=True)
c.arrow((325, 220), (325, 210), both=True)
c.save("architecture_layers")

# ---------------------------------------------------------------------------------------------------------
# Class diagram: backend modules treated as classes
# ---------------------------------------------------------------------------------------------------------
W, H = 690, 566
c = Canvas(W, H)
b = {}
b["auth"] = classbox(c, 10, 550, 145, "Auth / SessionService", ["login(email, password)", "refresh(token)", "logout(token, sid)",
                                                                         "revokeUserSessions(id)", "- lockout per (user, IP)"], C_APP)
b["audit"] = classbox(c, 10, 440, 145, "AuditMiddleware", ["on finish: write AuditLog", "action: READ, WRITE, DENIED,", "LOGIN_*; ids only, no content"], C_APP)
b["clin"] = classbox(c, 185, 550, 145, "ClinicalDataService", ["recordVitals()", "createLabReport()", "persistLabReport()", "assertPatientAccess()"], C_APP)
b["flag"] = classbox(c, 185, 450, 145, "LabFlagging", ["flagResult(value, range)", "selectRange(ranges, sex, age)", "interpretLabs() : patterns"], C_DATA)
b["ocr"] = classbox(c, 360, 550, 145, "LabReportService", ["extractReport(file)", "verifyReport(rows)", "saveClinicalReport()"], C_APP)
b["alert"] = classbox(c, 535, 550, 145, "AlertService", ["raise(type, key, ...)", "acknowledge(id)", "resolve(id)", "max 30 open / patient"], C_APP)
b["med"] = classbox(c, 360, 450, 145, "MedicationSafetyService", ["checkPrescription()", "reviewForSave()", "-> runSafetyCheck()", "(interactions, allergies,", " dosing, renal, hepatic)"], C_APP)
b["rec"] = classbox(c, 535, 450, 145, "PatientRecordService", ["savePrescriptionRecord()", "saveDiagnosisReport()", "saveXrayReport()"], C_APP)
b["risk"] = classbox(c, 10, 340, 145, "RiskAssessmentService", ["assess(user, patient)", "whatIf()  history()  cohort()", "buildConditions(): worst", " category wins"], C_APP)
b["pub"] = classbox(c, 10, 245, 145, "PublishedScores", ["idrs()  kfre()  pce()", "findrisc()", "-> status: ok | insufficient", "   | not_applicable"], C_DATA)
b["diag"] = classbox(c, 185, 340, 145, "DiagnosisModelService", ["predictDiagnosis(symptoms,", "  vitals, labs)", "sanitizeModelResponse()", "modelHealth()"], C_APP)
b["clinsup"] = classbox(c, 360, 340, 145, "ClinicalDecisionSupport", ["runDiagnosisForAssigned", "  Patient()", "runAiExplanation()  (optional)"], C_APP)
b["guide"] = classbox(c, 535, 340, 145, "GuidelineLibrary", ["draftWithAi()", "approve()  reject()", "retire()", "states: DRAFT, PUBLISHED,", " REJECTED, RETIRED"], C_APP)
b["enc"] = classbox(c, 185, 235, 145, "EncryptionExtension", ["Prisma client extension", "encrypt on write, decrypt on", " read: AES-256-GCM", "blind index: HMAC-SHA256", "refuses filter on ciphertext"], C_DATA)
b["key"] = classbox(c, 185, 135, 145, "KeyProvider", ["currentKeyId()", "getKey(keyId)", "blindIndexKey()"], C_DATA, stereo="<<interface>>")
b["envk"] = classbox(c, 360, 135, 145, "EnvKeyProvider", ["DATA_ENCRYPTION_KEYS"], C_INFRA)
b["kms"] = classbox(c, 535, 135, 145, "KmsKeyProvider", ["unwrap once at start-up", "fails closed if KMS is down"], C_INFRA)
b["prisma"] = classbox(c, 10, 140, 145, "PrismaClient", ["-> PostgreSQL", "26 models"], C_DATA)

A = lambda p, q, **k: c.arrow(p, q, head=6, **k)
A(mid(b["ocr"], "l"), mid(b["clin"], "r"))
A(mid(b["clin"], "b"), mid(b["flag"], "t"), dashed=True)
c.poly([mid(b["clin"], "t"), (mid(b["clin"], "t")[0], 558), (mid(b["alert"], "t")[0], 558), mid(b["alert"], "t")], dashed=True, head=6)
A(mid(b["med"], "r"), mid(b["rec"], "l"))
A(mid(b["rec"], "t"), mid(b["alert"], "b"), dashed=True)
A(mid(b["risk"], "b"), mid(b["pub"], "t"))
A(mid(b["risk"], "r"), mid(b["diag"], "l"), dashed=True)
A(mid(b["diag"], "r"), mid(b["clinsup"], "l"))
A(mid(b["clinsup"], "r"), mid(b["guide"], "l"), dashed=True)
A(mid(b["enc"], "b"), mid(b["key"], "t"))
A(mid(b["key"], "r"), mid(b["envk"], "l"), open_head=True)
A(mid(b["envk"], "r"), mid(b["kms"], "l"), open_head=True)
A(mid(b["enc"], "l"), mid(b["prisma"], "r"))
A(mid(b["auth"], "b"), mid(b["audit"], "t"), dashed=True, label="login outcomes", lpos=0.5, loff=(36, 0))
pa, pp = mid(b["audit"], "l"), mid(b["prisma"], "l")
c.poly([pa, (3, pa[1]), (3, pp[1]), pp], head=6, label="AuditLog rows", lpos=(52, 366), fs=5.8)
c.text(345, 22, "Services call Prisma through the encryption extension; dashed arrows are calls to alert and rule modules.", fs=6.2, italic=True)
c.save("class_diagram")
