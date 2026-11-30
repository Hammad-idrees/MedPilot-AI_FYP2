"""Scale the p{..cm} column widths of every tabular/longtable so the table fits the 15 cm text width.

Usage: python fit_tables.py [--write]. Without --write it only reports.
"""
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
TEXT_WIDTH_CM = 14.85          # a hair under 15 cm
TABCOL_PT = 4.0                # \tabcolsep set in thesis.tex
PT_PER_CM = 28.45
UNKNOWN_COL_CM = 1.6           # estimate for l, c and r columns

SPEC = re.compile(r"(\\begin\{(?:tabular|longtable)\})\{((?:[^{}]|\{[^{}]*\})*)\}")
PCOL = re.compile(r"p\{([0-9.]+)cm\}")

write = "--write" in sys.argv
paths = ["appendix.tex"] + [os.path.join("sections", f) for f in sorted(os.listdir(os.path.join(ROOT, "sections"))) if f.endswith(".tex")]
for rel in paths:
    path = os.path.join(ROOT, rel)
    s = open(path, encoding="utf8").read()

    def fix(m):
        spec = m.group(2)
        widths = [float(x) for x in PCOL.findall(spec)]
        if not widths:
            return m.group(0)
        other = len(re.findall(r"(?<![a-z{])[lcr](?![a-z])", PCOL.sub("", spec).replace("|", "")))
        ncols = len(widths) + other
        padding = ncols * 2 * TABCOL_PT / PT_PER_CM + (ncols + 1) * 0.04
        total = sum(widths) + other * UNKNOWN_COL_CM + padding
        if total <= TEXT_WIDTH_CM:
            return m.group(0)
        room = TEXT_WIDTH_CM - other * UNKNOWN_COL_CM - padding
        k = room / sum(widths)
        new = PCOL.sub(lambda w: "p{%.1fcm}" % (float(w.group(1)) * k), spec)
        print(f"{rel}: {total:.1f} cm -> scaled by {k:.2f}: {new}")
        return m.group(1) + "{" + new + "}"

    out = SPEC.sub(fix, s)
    if write and out != s:
        open(path, "w", encoding="utf8", newline="\n").write(out)
