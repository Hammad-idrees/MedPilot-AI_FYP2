from dg import *

# ---------------------------------------------------------------------------------------------------------
# Fig: deployment / box-and-line view of the real containers (docker-compose.yml)
# ---------------------------------------------------------------------------------------------------------
W, H = 650, 520
c = Canvas(W, H)

c.group(8, 135, 634, 315, "Docker Compose project (one host)", fc="#FBFCFD")

c.box(235, 468, 180, 40, "Browser\n(seven user roles)", fc=C_USER, fs=7.2)
c.box(235, 398, 180, 40, "tls-proxy  nginx :443 / :80\n(optional, profile tls)", fc=C_INFRA, ls="--", fs=7.0)
c.box(235, 322, 180, 50, "frontend  nginx :5173\nReact 19 single-page app,\nproxies /api to the backend", fc=C_APP, fs=7.0)
c.box(190, 200, 270, 82, "", fc=C_APP)
c.text(325, 268, "backend  Express 5 + Prisma 5  :5000", bold=True, fs=7.6)
c.text(325, 246, "routes -> middleware -> controllers -> services\n(auth, role check, rate limit, audit log)", fs=6.8)
c.text(325, 215, "field encryption; key provider env or aws-kms", fs=6.6, italic=True)

c.box(22, 322, 140, 50, "uptime-probe\n(optional, profile uptime)\npolls /api/health/ready", fc=C_INFRA, ls="--", fs=6.6)
c.box(22, 205, 140, 56, "db  PostgreSQL 16\npatients, labs, audit log,\nsessions, alerts", fc=C_DATA, fs=6.8)
c.box(22, 150, 140, 40, "backup (optional)\nscheduled pg_dump,\nrestore script", fc=C_INFRA, ls="--", fs=6.6)

c.box(488, 345, 148, 54, "ai-engine  FastAPI :8000\nrisk models (diabetes, heart,\nkidney) + SHAP; diagnosis model", fc=C_AI, fs=6.3)
c.box(488, 275, 148, 58, "ocr-service  FastAPI :8002\nreader: local Ollama vision\nmodel, PaddleOCR fallback\n(optional, profile ocr)", fc=C_AI, fs=6.3, ls="--")
c.box(488, 205, 148, 54, "xray-service  FastAPI :8003\nDenseNet-121 + Grad-CAM\nheat map (optional, profile xray)", fc=C_AI, fs=6.3, ls="--")

exts = [
    ("openFDA\ndrug labels", 14, 70),
    ("PubMed\nE-utilities", 134, 190),
    ("Anthropic Claude API\n(optional)", 254, 310),
    ("MedGemma host\nX-ray findings\n(optional)", 374, 430),
    ("AWS KMS\n(optional)", 494, 550),
]
for label, x, _ in exts:
    c.box(x, 20, 112, 54, label, fc=C_EXT, fs=6.8)

# arrows
c.arrow((325, 468), (325, 438), both=True, label="HTTPS", loff=(20, 0), fs=6.2)
c.arrow((325, 398), (325, 372), both=True)
c.arrow((325, 322), (325, 282), both=True, label="/api", loff=(14, 0), fs=6.2)
c.arrow((190, 233), (162, 233), both=True, label="SQL", loff=(0, 8), fs=6.2)
c.arrow((92, 205), (92, 190), both=False, label="dump", loff=(18, 0), fs=6.0)
c.arrow((162, 340), (206, 282), dashed=True, label="ready?", loff=(-4, 6), fs=6.0)
c.arrow((460, 272), (488, 380), both=True, head=6)
c.arrow((460, 250), (488, 304), both=True, head=6)
c.arrow((460, 224), (488, 232), both=True, head=6)
c.text(474, 330, "HTTP\n+ key", fs=5.8, bg=WHITE)

brown = "#8D6E63"
ys = {70: 126, 190: 119, 310: 112, 430: 119, 550: 126}
exits = {70: 210, 190: 250, 310: 310, 430: 390, 550: 440}
for _, x, tx in exts:
    ex = exits[tx]
    y = ys[tx]
    c.poly([(ex, 200), (ex, y), (tx, y), (tx, 74)], dashed=True, color=brown, head=6)

c.save("architecture_boxline")
