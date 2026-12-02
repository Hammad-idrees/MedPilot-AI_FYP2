"""Find characters that LaTeX treats as special in text mode: unescaped _ # & % ^ ~ and an odd number of $."""
import os
import re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
files = ["thesis.tex", "appendix.tex"] + [os.path.join("sections", f) for f in sorted(os.listdir(os.path.join(ROOT, "sections"))) if f.endswith(".tex")]
for f in files:
    lines = open(os.path.join(ROOT, f), encoding="utf8").read().split("\n")
    in_verb = False
    for n, line in enumerate(lines, 1):
        if "\\begin{verbatim}" in line:
            in_verb = True
        if in_verb:
            if "\\end{verbatim}" in line:
                in_verb = False
            continue
        s = re.sub(r"(?<!\\)%.*", "", line)
        if s.count("$") - s.count("\\$") * 1 > 0 and (s.count("$") - s.count("\\$")) % 2:
            print(f"{f}:{n}: odd number of $: {s.strip()[:90]}")
        # strip math segments, then look for text-mode specials
        t = re.sub(r"\$[^$]*\$", "", s)
        t = re.sub(r"\\\\(\[[^\]]*\])?", "", t)  # line breaks
        t = re.sub(r"\\[_#&%$^~{}]", "", t)
        t = re.sub(r"\\begin\{(align\*|equation|verbatim)\}.*", "", t)
        if "_" in t and not t.strip().startswith("\\input"):
            print(f"{f}:{n}: underscore in text: {t.strip()[:100]}")
        if "#" in t:
            print(f"{f}:{n}: hash: {t.strip()[:100]}")
        if "^" in t and "\\begin{align" not in t:
            print(f"{f}:{n}: caret in text: {t.strip()[:100]}")
