"""Small drawing helpers (matplotlib) for the report diagrams.

Every figure is drawn at its final printed width (6.5 in, the text width of the template is about 5.9 in and
LaTeX scales the picture down a little), so font sizes here are close to the printed sizes.
Coordinates are in "data units": x from 0 to W, y from 0 to H, y pointing up, 1 unit = 1/100 in unless noted.
"""
import os
import textwrap

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Polygon, Ellipse, Circle, Rectangle

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "figures")
os.makedirs(OUT, exist_ok=True)

INK = "#263238"
EDGE = "#455A64"
C_APP = "#E3EEFB"      # application code
C_DATA = "#E4F3E7"     # storage
C_EXT = "#FFF1DA"      # external or optional
C_AI = "#EEE6F8"       # python model services
C_INFRA = "#EFF1F2"    # infrastructure
C_USER = "#FDE7E7"     # people
C_WARN = "#FFF9C4"
WHITE = "#FFFFFF"

plt.rcParams.update({
    "font.family": "DejaVu Sans",
    "font.size": 7.5,
    "axes.linewidth": 0,
    "pdf.fonttype": 42,
})


class Canvas:
    def __init__(self, w, h, scale=100.0):
        self.w, self.h = w, h
        self.fig = plt.figure(figsize=(w / scale, h / scale))
        self.ax = self.fig.add_axes([0, 0, 1, 1])
        self.ax.set_xlim(0, w)
        self.ax.set_ylim(0, h)
        self.ax.axis("off")
        self.scale = scale

    # --- shapes -------------------------------------------------------------------------------------------
    def box(self, x, y, w, h, text="", fc=C_APP, ec=EDGE, fs=7.5, bold=False, lw=0.9, round_=4, align="center",
            wrap=None, ls="-", color=INK, valign="center", title=None, zorder=2):
        """x, y is the bottom-left corner."""
        p = FancyBboxPatch((x, y), w, h, boxstyle=f"round,pad=0,rounding_size={round_}", fc=fc, ec=ec, lw=lw,
                           ls=ls, zorder=zorder)
        self.ax.add_patch(p)
        if title:
            self.ax.text(x + w / 2, y + h - 5, title, ha="center", va="top", fontsize=fs, fontweight="bold",
                         color=color, zorder=zorder + 1)
        if text:
            if wrap:
                text = "\n".join(textwrap.fill(t, wrap) for t in text.split("\n"))
            tx = x + w / 2 if align == "center" else x + 6
            ty = y + h / 2 if valign == "center" else y + h - (16 if title else 6)
            self.ax.text(tx, ty, text, ha=align, va="center" if valign == "center" else "top", fontsize=fs,
                         fontweight="bold" if bold else "normal", color=color, zorder=zorder + 1, linespacing=1.25)
        return (x, y, w, h)

    def group(self, x, y, w, h, title, fc="#FAFAFA", ec="#90A4AE", fs=7.5, ls="--"):
        p = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0,rounding_size=6", fc=fc, ec=ec, lw=0.9, ls=ls, zorder=0)
        self.ax.add_patch(p)
        self.ax.text(x + 7, y + h - 5, title, ha="left", va="top", fontsize=fs, fontweight="bold", color="#546E7A",
                     zorder=1)

    def text(self, x, y, s, fs=7.5, ha="center", va="center", bold=False, color=INK, italic=False, rot=0, bg=None):
        kw = {}
        if bg:
            kw["bbox"] = dict(fc=bg, ec="none", pad=1.2)
        self.ax.text(x, y, s, ha=ha, va=va, fontsize=fs, fontweight="bold" if bold else "normal", color=color,
                     style="italic" if italic else "normal", rotation=rot, zorder=6, linespacing=1.25, **kw)

    def diamond(self, cx, cy, w, h, text="", fc=C_WARN, fs=7):
        pts = [(cx, cy + h / 2), (cx + w / 2, cy), (cx, cy - h / 2), (cx - w / 2, cy)]
        self.ax.add_patch(Polygon(pts, closed=True, fc=fc, ec=EDGE, lw=0.9, zorder=2))
        if text:
            self.ax.text(cx, cy, text, ha="center", va="center", fontsize=fs, color=INK, zorder=3, linespacing=1.15)

    def ellipse(self, cx, cy, w, h, text="", fc=C_APP, fs=7, ec=EDGE):
        self.ax.add_patch(Ellipse((cx, cy), w, h, fc=fc, ec=ec, lw=0.9, zorder=2))
        if text:
            self.ax.text(cx, cy, text, ha="center", va="center", fontsize=fs, color=INK, zorder=3, linespacing=1.15)

    def dot(self, cx, cy, r=5, fc=INK):
        self.ax.add_patch(Circle((cx, cy), r, fc=fc, ec=INK, lw=0.9, zorder=3))

    def endpoint(self, cx, cy, r=6):
        self.ax.add_patch(Circle((cx, cy), r, fc=WHITE, ec=INK, lw=1.0, zorder=3))
        self.ax.add_patch(Circle((cx, cy), r - 2.6, fc=INK, ec=INK, lw=0.5, zorder=4))

    def bar(self, cx, cy, w, h=4):
        self.ax.add_patch(Rectangle((cx - w / 2, cy - h / 2), w, h, fc=INK, ec=INK, zorder=3))

    def person(self, cx, cy, label, fs=7, fc=C_USER):
        """stick figure, label underneath; cy is the centre of the head."""
        r = 6
        self.ax.add_patch(Circle((cx, cy), r, fc=fc, ec=EDGE, lw=0.9, zorder=2))
        self.ax.plot([cx, cx], [cy - r, cy - 26], color=EDGE, lw=0.9, zorder=2)
        self.ax.plot([cx - 9, cx + 9], [cy - 13, cy - 13], color=EDGE, lw=0.9, zorder=2)
        self.ax.plot([cx, cx - 8], [cy - 26, cy - 38], color=EDGE, lw=0.9, zorder=2)
        self.ax.plot([cx, cx + 8], [cy - 26, cy - 38], color=EDGE, lw=0.9, zorder=2)
        self.ax.text(cx, cy - 46, label, ha="center", va="top", fontsize=fs, color=INK, zorder=3, linespacing=1.15)

    # --- lines --------------------------------------------------------------------------------------------
    def arrow(self, p, q, label=None, dashed=False, both=False, rad=0.0, fs=6.5, lpos=0.5, loff=(0, 0),
              color=EDGE, lw=0.9, head=7, open_head=False, lbg=WHITE, label_rot=0):
        style = ("<|-|>" if both else "-|>") if not open_head else ("<->" if both else "->")
        a = FancyArrowPatch(p, q, arrowstyle=style, mutation_scale=head, lw=lw, color=color,
                            ls="--" if dashed else "-", connectionstyle=f"arc3,rad={rad}", zorder=4,
                            shrinkA=0, shrinkB=0)
        self.ax.add_patch(a)
        if label:
            mx = p[0] + (q[0] - p[0]) * lpos + loff[0]
            my = p[1] + (q[1] - p[1]) * lpos + loff[1]
            self.ax.text(mx, my, label, ha="center", va="center", fontsize=fs, color=INK, zorder=6,
                         bbox=dict(fc=lbg, ec="none", pad=0.8) if lbg else None, rotation=label_rot,
                         linespacing=1.15)

    def poly(self, pts, dashed=False, arrow=True, color=EDGE, lw=0.9, label=None, lpos=None, fs=6.5, head=7,
             lbg=WHITE):
        """polyline with an arrowhead on the last segment."""
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        self.ax.plot(xs[:-1] + [xs[-2] + (xs[-1] - xs[-2]) * 0.0], ys[:-1] + [ys[-2]], alpha=0)  # keep limits
        for i in range(len(pts) - 2):
            self.ax.plot([pts[i][0], pts[i + 1][0]], [pts[i][1], pts[i + 1][1]], color=color, lw=lw,
                         ls="--" if dashed else "-", zorder=4, solid_capstyle="butt")
        last = FancyArrowPatch(pts[-2], pts[-1], arrowstyle="-|>" if arrow else "-", mutation_scale=head, lw=lw,
                               color=color, ls="--" if dashed else "-", zorder=4, shrinkA=0, shrinkB=0)
        self.ax.add_patch(last)
        if label and lpos:
            self.ax.text(lpos[0], lpos[1], label, ha="center", va="center", fontsize=fs, color=INK, zorder=6,
                         bbox=dict(fc=lbg, ec="none", pad=0.8) if lbg else None, linespacing=1.15)

    def line(self, p, q, dashed=False, color=EDGE, lw=0.9, zorder=3):
        self.ax.plot([p[0], q[0]], [p[1], q[1]], color=color, lw=lw, ls="--" if dashed else "-", zorder=zorder)

    def save(self, name):
        for ext in ("pdf", "png"):
            self.fig.savefig(os.path.join(OUT, f"{name}.{ext}"), dpi=220 if ext == "png" else None, bbox_inches="tight", pad_inches=0.04)
        plt.close(self.fig)
        print("wrote", name)


# ------------------------------------------------------------------------------------------------------------
def sequence(name, participants, messages, width=650, row=24, top=70, notes=None, fs=6.8, title_h=30, fills=None,
             bottom=20, groups=None):
    """UML-style sequence diagram.

    participants: list of (label, kind) where kind in {"actor","app","ai","data","ext"}.
    messages: list of tuples (src, dst, text, style) with style in {"call","ret","self","note","gap"}.
              src/dst are participant indices. A "gap" message (src=None) adds vertical spacing and a label
              across the whole diagram (used for alt/opt frames: text shown on the left).
    """
    n = len(participants)
    margin = 20
    colw = (width - 2 * margin) / n
    xs = [margin + colw * (i + 0.5) for i in range(n)]
    LH = 11.0
    cw = 0.72 * (fs - 0.3)   # approximate width of one character in data units

    def wrap(text, width_units):
        return textwrap.wrap(text, max(12, int(width_units / cw))) or [""]

    need = 0.0
    for src, dst, text, style in messages:
        if style == "gap":
            need += max(row, 12 + LH * len(wrap(text, width - 2 * margin - 14)) + 6)
        elif style == "self":
            room = width - margin - (xs[src] + 28)
            ln = wrap(text, room) if room >= 120 else wrap(text, xs[src] - margin - 10)
            need += row + LH * (len(ln) - 1)
        elif style == "note":
            need += row
        else:
            need += row + LH * (len(wrap(text, abs(xs[dst] - xs[src]) + 60)) - 1)
    height = top + need + bottom
    cv = Canvas(width, height)
    kinds = {"actor": C_USER, "app": C_APP, "ai": C_AI, "data": C_DATA, "ext": C_EXT}
    bw = min(colw - 8, 100)
    for i, (label, kind) in enumerate(participants):
        cv.box(xs[i] - bw / 2, height - 8 - title_h, bw, title_h, label, fc=kinds[kind], fs=fs, bold=True)
        cv.line((xs[i], height - 8 - title_h), (xs[i], bottom), dashed=True, color="#90A4AE", zorder=1)
    y = height - 8 - title_h - row * 0.75
    for m in messages:
        src, dst, text, style = m
        if style == "gap":
            lines = wrap(text, width - 2 * margin - 14)
            h = 12 + LH * len(lines)
            cv.box(margin, y - h / 2, width - 2 * margin, h, "\n".join(lines), fc="#F6F7F8", ec="#B0BEC5",
                   fs=fs - 0.4, round_=2, ls=":", lw=0.7, color="#37474F", align="left", zorder=5)
            y -= max(row, h + 6)
            continue
        if style == "self":
            x0 = xs[src]
            room = width - margin - (x0 + 28)
            if room >= 120:
                lines, tx, ha = wrap(text, room), x0 + 28, "left"
            else:
                lines, tx, ha = wrap(text, x0 - margin - 10), x0 - 8, "right"
            extra = LH * (len(lines) - 1)
            y -= extra / 2
            if ha == "left":
                cv.poly([(x0, y + 4), (x0 + 22, y + 4), (x0 + 22, y - 6), (x0 + 2, y - 6)], head=6)
            else:
                cv.poly([(x0, y + 4), (x0 - 22, y + 4), (x0 - 22, y - 6), (x0 - 2, y - 6)], head=6)
                tx = x0 - 26
            cv.text(tx, y - 1, "\n".join(lines), fs=fs - 0.3, ha=ha, bg=WHITE)
            y -= extra / 2
        elif style == "note":
            x0 = xs[src]
            cv.box(x0 - 52, y - 8, 104, 16, text, fc=C_WARN, fs=fs - 0.8, round_=2, lw=0.6)
        else:
            x0, x1 = xs[src], xs[dst]
            lines = wrap(text, abs(x1 - x0) + 60)
            y -= LH * (len(lines) - 1)
            cv.arrow((x0, y), (x1, y), dashed=(style == "ret"), head=6)
            cv.text((x0 + x1) / 2, y + 2.2, "\n".join(lines), fs=fs - 0.3, va="bottom", bg=WHITE)
        y -= row
    cv.save(name)
    return cv
