"""Static sanity checks for the LaTeX sources (no TeX engine needed).

Checks braces, begin/end pairing, algorithmic If/For/Function pairing, labels and references, citations against bib.bib,
included graphics and inputs. It does not replace compiling the report.
"""
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SEC = os.path.join(ROOT, "sections")
files = ["thesis.tex", "appendix.tex"] + [os.path.join("sections", f) for f in sorted(os.listdir(SEC)) if f.endswith(".tex")]
problems = []
text = {}

COMMENT = re.compile(r"(?<!\\)%.*")
ESCAPED_BRACE = re.compile(r"\\[{}]")
ENV = re.compile(r"\\(begin|end)\{([A-Za-z*]+)\}")

for f in files:
    raw = open(os.path.join(ROOT, f), encoding="utf8").read()
    s = COMMENT.sub("", raw)
    # remove verbatim blocks before checking braces
    s_v = re.sub(r"\\begin\{verbatim\}.*?\\end\{verbatim\}", "", s, flags=re.S)
    text[f] = s_v
    depth = 0
    for ch in ESCAPED_BRACE.sub("", s_v):
        depth += ch == "{"
        depth -= ch == "}"
        if depth < 0:
            problems.append(f + ": closing brace without opening")
            break
    if depth > 0:
        problems.append(f"{f}: {depth} unclosed brace(s)")
    stack = []
    for m in ENV.finditer(s_v):
        kind, env = m.groups()
        line = s_v.count("\n", 0, m.start()) + 1
        if kind == "begin":
            stack.append((env, line))
        else:
            if not stack or stack[-1][0] != env:
                problems.append(f"{f}: end of {env} at line {line} does not match {stack[-1] if stack else None}")
                break
            stack.pop()
    for env, line in stack:
        problems.append(f"{f}: begin of {env} at line {line} never closed")

all_text = "\n".join(text.values())
pairs = [(r"\\If\{", r"\\EndIf"), (r"\\(?:For|ForAll)\{", r"\\EndFor"), (r"\\Function\{", r"\\EndFunction")]
for a, b in pairs:
    na, nb = len(re.findall(a, all_text)), len(re.findall(b, all_text))
    if na != nb:
        problems.append(f"algorithmic: {na} openers {a} but {nb} closers {b}")

labels = re.findall(r"\\label\{([^}]+)\}", all_text)
refs = set(re.findall(r"\\(?:ref|pageref)\{([^}]+)\}", all_text))
for r in sorted(refs - set(labels)):
    problems.append("undefined reference: " + r)
for lab in sorted({x for x in labels if labels.count(x) > 1}):
    problems.append("duplicate label: " + lab)

bib = open(os.path.join(ROOT, "bib.bib"), encoding="utf8").read()
keys = set(re.findall(r"@\w+\{([^,]+),", bib))
cites = set()
for m in re.findall(r"\\cite[a-z]*\{([^}]+)\}", all_text):
    cites.update(x.strip() for x in m.split(","))
for c in sorted(cites - keys):
    problems.append("citation without bib entry: " + c)
for k in sorted(keys - cites):
    problems.append("bib entry never cited: " + k)

for g in re.findall(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}", all_text):
    if not os.path.exists(os.path.join(ROOT, g)):
        problems.append("missing graphic: " + g)
for p in re.findall(r"\\input\{([^}]+)\}", all_text):
    if not os.path.exists(os.path.join(ROOT, p + ".tex")):
        problems.append("missing input: " + p)

print(f"files {len(files)}  labels {len(labels)}  refs {len(refs)}  cites {len(cites)}  bib entries {len(keys)}")
print("\n".join(problems) if problems else "no problems found")
sys.exit(1 if problems else 0)
