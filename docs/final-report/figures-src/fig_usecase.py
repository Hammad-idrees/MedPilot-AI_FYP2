from dg import *

W, H = 650, 660
c = Canvas(W, H)
c.box(92, 8, 466, 644, "", fc="#FCFDFE", ec="#90A4AE", ls="-", round_=6, zorder=0)
c.text(325, 640, "MedPilot AI", bold=True, fs=9)

ROWS = [585 - 66 * i for i in range(8)]
A, B, C = 165, 325, 487
EW, EH = 138, 40

uc = {}


def make(col, row, key, text, fc=C_APP):
    x, y = col, ROWS[row]
    c.ellipse(x, y, EW, EH, text, fc=fc, fs=6.2)
    uc[key] = (x, y)


make(A, 0, "01", "UC-01 Upload and process\nlab report")
make(A, 1, "03", "UC-03 Create / update\npatient profile")
make(A, 2, "02", "UC-02 Detect and flag\nabnormal results", C_DATA)
make(A, 3, "04", "UC-04 View patient\nhistory and trends")
make(A, 4, "19", "UC-19 Record vitals, labs\nand assessments (nurse)")
make(A, 5, "07", "UC-07 Assess future\ndisease risk")
make(A, 6, "08", "UC-08 Stratify patients\nby risk level")
make(B, 0, "05", "UC-05 Generate differential\ndiagnosis")
make(B, 1, "06", "UC-06 Suggest guideline-\nbased treatment")
make(B, 2, "21", "UC-21 Draft, review and\napprove a guideline")
make(B, 3, "09", "UC-09 Check interactions\nand allergies")
make(B, 4, "10", "UC-10 Recommend\npatient-specific dosage")
make(B, 5, "11", "UC-11 Chest X-ray\nanalysis")
make(B, 6, "12", "UC-12 Guided clinical\ninterview")
make(B, 7, "13", "UC-13 Search medical\nliterature")
make(C, 0, "14", "UC-14 Notify clinician of\nabnormal results", C_DATA)
make(C, 1, "15", "UC-15 Authenticate users,\nenforce roles")
make(C, 2, "16", "UC-16 Review audit log")
make(C, 3, "17", "UC-17 Manage user\naccounts and roles")
make(C, 4, "20", "UC-20 Manage clinic risk\nsettings, recalibration")
make(C, 5, "22", "UC-22 Export de-identified\nresearch data")
make(C, 6, "18", "UC-18 Encrypt and decrypt\npatient data (AES-256)", C_DATA)

actors_l = {"Receptionist": (38, 575), "Doctor": (38, 400), "Nurse": (38, 235), "Student": (38, 100)}
actors_r = {"System\nadministrator": (612, 470), "Lab\nadministrator": (612, 345), "Researcher": (612, 215)}
for name, (x, y) in {**actors_l, **actors_r}.items():
    c.person(x, y, name, fs=6.6)

LIGHT = "#90A4AE"


def link(actor, key, side="L"):
    x, y = (actors_l if side == "L" else actors_r)[actor]
    ux, uy = uc[key]
    start = (x + 14, y - 13) if side == "L" else (x - 14, y - 13)
    end = (ux - EW / 2, uy) if side == "L" else (ux + EW / 2, uy)
    c.line(start, end, color=LIGHT, lw=0.7)


for k in ("01", "03"):
    link("Receptionist", k)
for k in ("04", "07", "08", "05", "06", "21", "09", "10", "11", "12", "13"):
    link("Doctor", k)
for k in ("04", "19", "07"):
    link("Nurse", k)
link("Student", "04")
for k in ("16", "17", "20"):
    link("System\nadministrator", k, "R")
link("Lab\nadministrator", "16", "R")
link("Researcher", "22", "R")

# include relations (UC-01 and UC-19 include UC-02)
c.arrow((A, ROWS[0] - EH / 2), (A, ROWS[1] + EH / 2), dashed=True, head=6)
c.text(A + 40, (ROWS[0] + ROWS[1]) / 2, "<<include>>", fs=5.8, italic=True)
c.arrow((A, ROWS[2] + EH / 2), (A, ROWS[1] - EH / 2), dashed=True, head=6)
c.text(A + 40, (ROWS[1] + ROWS[2]) / 2, "<<include>>", fs=5.8, italic=True)
c.save("usecase_diagram")
