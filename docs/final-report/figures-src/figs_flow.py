from dg import *

# ---------------------------------------------------------------------------------------------------------
# Activity diagram: one consultation
# ---------------------------------------------------------------------------------------------------------
W, H = 650, 790
c = Canvas(W, H)
X = 325


def act(cx, cy, text, w=230, h=30, fc=C_APP):
    c.box(cx - w / 2, cy - h / 2, w, h, text, fc=fc, fs=6.8, round_=9)


c.dot(X, 772, 6)
act(X, 735, "Sign in (role dashboard)")
act(X, 685, "Receptionist registers the patient (duplicate check)\nand assigns a doctor", w=290, h=34)
c.diamond(X, 625, 150, 46, "Lab report on\npaper or PDF?", fs=6.6)
act(530, 625, "Upload; OCR reads it; staff\nreview and verify rows", w=170, h=36, fc=C_AI)
act(X, 560, "Doctor opens the patient: vitals,\nflagged labs, trends, alerts", w=250, h=34)
c.bar(X, 520, 440)
act(130, 482, "Differential\ndiagnosis", w=150, h=34)
act(X, 482, "Risk assessment\n(model + published scores)", w=170, h=34)
act(520, 482, "Chest X-ray\nanalysis (if a film)", w=150, h=34)
c.bar(X, 444, 440)
act(X, 402, "Choose a guideline regimen or write a prescription", w=300)
act(X, 352, "Server safety check: interactions, allergies,\ncontraindications, duplicates, dose, renal, hepatic", w=320, h=34, fc=C_DATA)
c.diamond(X, 290, 190, 52, "Critical flag, or a drug\nthat could not be checked?", fs=6.5)
act(95, 290, "Doctor writes a reason (5+ characters)\nand/or ticks 'checked elsewhere'", w=170, h=40, fc=C_WARN)
act(X, 222, "Save prescription + safety review (encrypted); PDF", w=310)
act(X, 172, "Alerts (conflict, high risk, critical lab) and\nfollow-up tasks reach the assigned doctor", w=310, h=34, fc=C_DATA)
c.endpoint(X, 122)

A = lambda p, q, **k: c.arrow(p, q, head=6, **k)
A((X, 766), (X, 750))
A((X, 720), (X, 702))
A((X, 668), (X, 648))
A((X + 75, 625), (445, 625), label="yes", fs=6, loff=(0, 8))
c.poly([(530, 607), (530, 577), (X + 125 + 1, 577)], head=6)
c.poly([(X, 602), (X, 577)], head=6)
c.text(X + 14, 592, "no", fs=6)
A((X, 543), (X, 522))
for sx in (130, X, 520):
    A((sx, 520), (sx, 499))
    A((sx, 465), (sx, 446))
A((X, 442), (X, 417))
A((X, 387), (X, 369))
A((X, 335), (X, 316))
A((X - 95, 290), (195, 290), label="yes", fs=6, loff=(0, 8))
c.poly([(100, 270), (100, 222), (X - 155, 222)], head=6)
c.poly([(X, 264), (X, 237)], head=6)
c.text(X + 14, 250, "no", fs=6)
A((X, 207), (X, 189))
A((X, 155), (X, 129))
c.save("activity_consultation")

# ---------------------------------------------------------------------------------------------------------
# State diagrams: six small ones
# ---------------------------------------------------------------------------------------------------------
W, H = 650, 560
c = Canvas(W, H)


def state(cx, cy, text, w=100, h=26, fc=C_APP):
    c.box(cx - w / 2, cy - h / 2, w, h, text, fc=fc, fs=6.6, round_=10)
    return (cx, cy, w, h)


def panel(x, y, w, h, title):
    c.group(x, y, w, h, title, fc="#FBFCFD", ls="-")


# 1 LabDocument
panel(8, 380, 310, 172, "LabDocument (scanned lab report)")
c.dot(30, 485, 5)
state(110, 485, "PENDING_REVIEW", w=110)
state(260, 485, "VERIFIED", w=90, fc=C_DATA)
c.arrow((35, 485), (55, 485), head=6)
c.arrow((165, 485), (215, 485), label="verify (PUT)", fs=6, loff=(0, 9))
c.poly([(280, 472), (280, 440), (240, 440), (240, 472)], head=6)
c.text(260, 432, "verify again: old clinical\nreport replaced", fs=5.8)
c.text(160, 405, "delete: removes the file and the clinical report", fs=6, italic=True)

# 2 Alert
panel(332, 380, 310, 172, "Alert")
c.dot(354, 485, 5)
state(432, 485, "open", w=70)
state(520, 485, "acknowledged", w=88)
state(603 - 3, 425, "resolved", w=70, fc=C_DATA)
c.arrow((359, 485), (396, 485), head=6)
c.arrow((468, 485), (476, 485), head=6)
c.poly([(432, 472), (432, 445), (380, 445), (380, 472)], head=6)
c.text(405, 436, "same alert again:\noccurrences + 1", fs=5.8)
c.arrow((520, 472), (590, 438), head=6, label="resolve", fs=6)
c.arrow((445, 472), (575, 440), head=6, dashed=True, rad=0.0)
c.text(530, 405, "raise() makes a new alert after acknowledgement", fs=5.8, italic=True)

# 3 FollowUp
panel(8, 205, 310, 165, "FollowUp")
c.dot(30, 300, 5)
state(100, 300, "OPEN", w=70)
state(240, 335, "DONE", w=70, fc=C_DATA)
state(240, 265, "CANCELLED", w=90, fc=C_INFRA)
c.arrow((35, 300), (62, 300), head=6)
c.arrow((136, 305), (206, 332), head=6, label="complete", fs=6)
c.arrow((136, 296), (198, 268), head=6, label="cancel", fs=6)
c.poly([(80, 287), (80, 240), (150, 240), (150, 287)], head=6)
c.text(115, 228, "overdue job: one FOLLOW_UP_DUE alert", fs=5.8)

# 4 GuidelineVersion
panel(332, 205, 310, 165, "GuidelineVersion")
c.dot(354, 300, 5)
state(420, 300, "DRAFT", w=70, fc=C_WARN)
state(560, 335, "PUBLISHED", w=90, fc=C_DATA)
state(560, 265, "REJECTED", w=80, fc=C_INFRA)
state(590, 228, "RETIRED", w=70, fc=C_INFRA)
c.arrow((359, 300), (384, 300), head=6)
c.arrow((456, 306), (516, 330), head=6, label="approve", fs=6)
c.arrow((456, 294), (520, 268), head=6, label="reject", fs=6)
c.poly([(600, 322), (626, 322), (626, 245), (600, 245)], head=6, label="retire", lpos=(626, 285))
c.text(430, 222, "approving a new version retires the old one", fs=5.8, italic=True)

# 5 Session
panel(8, 28, 310, 168, "Session (one per sign-in)")
c.dot(30, 120, 5)
state(100, 120, "active", w=80)
state(250, 155, "revoked", w=80, fc=C_INFRA)
state(250, 85, "expired", w=80, fc=C_INFRA)
c.arrow((35, 120), (58, 120), head=6)
c.arrow((135, 125), (212, 152), head=6, label="logout, reuse\ndetected", fs=5.8, lpos=0.45, loff=(-4, 8))
c.arrow((135, 115), (212, 88), head=6, label="12 h idle or\n7 d absolute", fs=5.8, lpos=0.45, loff=(-4, -9))
c.poly([(85, 107), (85, 62), (130, 62), (130, 107)], head=6)
c.text(108, 48, "refresh: rotate token", fs=5.8)

# 6 RiskRecalibration
panel(332, 28, 310, 168, "RiskRecalibration (per condition)")
c.dot(354, 120, 5)
state(425, 120, "PROPOSED", w=80, fc=C_WARN)
state(540, 155, "ACTIVE", w=70, fc=C_DATA)
state(580, 85, "RETIRED", w=70, fc=C_INFRA)
c.arrow((359, 120), (383, 120), head=6)
c.arrow((462, 125), (505, 150), head=6, label="activate\n(confirm)", fs=5.8)
c.arrow((462, 115), (545, 88), head=6, label="discard", fs=5.8, loff=(0, -8))
c.arrow((545, 141), (575, 99), head=6, label="retire", fs=5.8, loff=(14, 0))
c.text(485, 40, "one ACTIVE row per condition; slope in (0, 5]", fs=5.8, italic=True)
c.save("state_diagrams")
