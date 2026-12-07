from dg import *

# Layout rule: every actor's lines end on the left (or right) edge of ONE column of ovals, so no line can
# cross an oval. Use cases of the left-hand actors form the left column, those of the right-hand actors the
# right column; UC-02 sits in the middle because two use cases include it.
W, H = 700, 780
c = Canvas(W, H)
c.box(92, 8, 536, 764, "", fc="#FCFDFE", ec="#90A4AE", ls="-", round_=6, zorder=0)
c.text(360, 760, "MedPilot AI", bold=True, fs=9)

PITCH = 49
TOP = 722
EH = 36
LX, LW = 192, 190      # left column centre and width
MX, MW = 372, 124      # middle column
RX, RW = 530, 150      # right column

uc = {}


def make(x, y, w, key, text, fc=C_APP):
    c.ellipse(x, y, w, EH, text, fc=fc, fs=6.2)
    uc[key] = (x, y, w)


LEFT = [
    ("01", "UC-01 Upload and process\nlab report"),
    ("03", "UC-03 Create / update\npatient profile"),
    ("05", "UC-05 Generate differential\ndiagnosis"),
    ("06", "UC-06 Suggest guideline-\nbased treatment"),
    ("21", "UC-21 Draft, review and\napprove a guideline"),
    ("09", "UC-09 Check interactions\nand allergies"),
    ("10", "UC-10 Recommend\npatient-specific dosage"),
    ("11", "UC-11 Chest X-ray\nanalysis"),
    ("12", "UC-12 Guided clinical\ninterview"),
    ("13", "UC-13 Search medical\nliterature"),
    ("08", "UC-08 Stratify patients\nby risk level"),
    ("19", "UC-19 Record vitals, labs\nand assessments (nurse)"),
    ("07", "UC-07 Assess future\ndisease risk"),
    ("04", "UC-04 View patient\nhistory and trends"),
]
for i, (k, t) in enumerate(LEFT):
    make(LX, TOP - PITCH * i, LW, k, t)

make(MX, TOP - PITCH * 6.5, MW, "02", "UC-02 Detect and flag\nabnormal results", C_DATA)

RIGHT = [
    ("14", "UC-14 Notify clinician of\nabnormal results", C_DATA),
    ("15", "UC-15 Authenticate users,\nenforce roles", C_APP),
    ("17", "UC-17 Manage user\naccounts and roles", C_APP),
    ("20", "UC-20 Manage clinic risk\nsettings, recalibration", C_APP),
    ("16", "UC-16 Review audit log", C_APP),
    ("22", "UC-22 Export de-identified\nresearch data", C_APP),
    ("18", "UC-18 Encrypt and decrypt\npatient data (AES-256)", C_DATA),
]
for i, (k, t, fc) in enumerate(RIGHT):
    make(RX, TOP - PITCH * (2 + i * 1.5), RW, k, t, fc)


def ypos(key):
    return uc[key][1]


actors_l = {
    "Receptionist": (40, (ypos("01") + ypos("03")) / 2 + 20),
    "Doctor": (40, ypos("11") + 20),
    "Nurse": (40, ypos("19") + 10),
    "Student": (40, ypos("04")),
}
actors_r = {
    "System\nadministrator": (660, ypos("17") + 20),
    "Lab\nadministrator": (660, ypos("16") + 38),
    "Researcher": (660, ypos("22") + 20),
}
for name, (x, y) in {**actors_l, **actors_r}.items():
    c.person(x, y, name, fs=6.6)

LIGHT = "#78909C"


def link(actor, key, side="L"):
    x, y = (actors_l if side == "L" else actors_r)[actor]
    ux, uy, uw = uc[key]
    start = (x + 12, y - 13) if side == "L" else (x - 12, y - 13)
    end = (ux - uw / 2 + 2, uy) if side == "L" else (ux + uw / 2 - 2, uy)
    c.line(start, end, color=LIGHT, lw=0.7)


for k in ("01", "03"):
    link("Receptionist", k)
for k in ("05", "06", "21", "09", "10", "11", "12", "13", "08", "07", "04"):
    link("Doctor", k)
for k in ("19", "07", "04"):
    link("Nurse", k)
link("Student", "04")
for k in ("17", "20", "16"):
    link("System\nadministrator", k, "R")
link("Lab\nadministrator", "16", "R")
link("Researcher", "22", "R")

# include relations: UC-01 and UC-19 include UC-02 (dashed arrow from the including to the included use case)
x1, y1, w1 = uc["01"]
x2, y2, w2 = uc["02"]
c.arrow((x1 + w1 / 2, y1), (x2 - 30, y2 + EH / 2 - 1), dashed=True, head=6, label="<<include>>", fs=5.8,
        lpos=0.55, loff=(0, 0), lbg="#FCFDFE")
x3, y3, w3 = uc["19"]
c.arrow((x3 + w3 / 2, y3), (x2 - 30, y2 - EH / 2 + 1), dashed=True, head=6, label="<<include>>", fs=5.8,
        lpos=0.55, loff=(0, 0), lbg="#FCFDFE")
c.save("usecase_diagram")
