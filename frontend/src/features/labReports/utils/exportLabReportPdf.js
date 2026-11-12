const BLUE = [37, 99, 235];
const INDIGO = [79, 70, 229];
const SLATE_900 = [15, 23, 42];
const SLATE_500 = [100, 116, 139];
const SLATE_400 = [148, 163, 184];
const SLATE_100 = [241, 245, 249];
const SLATE_50 = [248, 250, 252];

const STATUS = {
  high:    { label: "HIGH",     text: [185, 28, 28],  fill: [254, 242, 242] },
  low:     { label: "LOW",      text: [180, 83, 9],   fill: [255, 251, 235] },
  normal:  { label: "NORMAL",   text: [4, 120, 87],   fill: null },
  unknown: { label: "NO RANGE", text: SLATE_500,      fill: null },
};

const LOW_CONFIDENCE = 85;

// Built-in PDF fonts only cover Latin-1; map common lab symbols and drop anything else.
function pdfSafe(value) {
  return String(value ?? "")
    .replace(/μ/g, "µ")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => "^" + "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c))
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF–—•]/g, "");
}

function ageFrom(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age;
}

function fmtDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function infoPanel(doc, { x, y, w, title, items }) {
  const rowH = 5.6;
  const labelW = 27;
  const h = 10 + items.length * rowH;
  doc.setFillColor(...SLATE_50);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...INDIGO);
  doc.text(title.toUpperCase(), x + 4, y + 6);

  items.forEach(([label, value], i) => {
    const cy = y + 12 + i * rowH;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_400);
    doc.text(pdfSafe(label), x + 4, cy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_900);
    const lines = doc.splitTextToSize(pdfSafe(value || "—"), w - labelW - 8);
    doc.text(lines.length > 1 ? `${lines[0].replace(/\s+$/, "")}…` : lines[0], x + 4 + labelW, cy);
  });
  return y + h;
}

/**
 * Build and download a PDF of a digitized lab report.
 * result: { metadata, confidence, rows }, patient: linked patient (may be null).
 */
export async function exportLabReportPdf({ result, patient, sourceFileName, verified }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const generatedAt = new Date();
  const rows = result.rows || [];
  const { metadata = {} } = result;

  // ── header band
  doc.setFillColor(...BLUE);
  doc.rect(0, 0, pageW, 30, "F");
  doc.setFillColor(...INDIGO);
  doc.rect(pageW * 0.62, 0, pageW * 0.38, 30, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("MedPilot AI", margin, 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text("Digitized Laboratory Report", margin, 21);

  const badge = verified ? "VERIFIED" : "DRAFT - NOT VERIFIED";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  const badgeW = doc.getTextWidth(badge) + 8;
  doc.setFillColor(...(verified ? [16, 185, 129] : [245, 158, 11]));
  doc.roundedRect(pageW - margin - badgeW, 8, badgeW, 7, 3.5, 3.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(badge, pageW - margin - badgeW / 2, 12.6, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(`Generated ${generatedAt.toLocaleString("en-GB")}`, pageW - margin, 22, { align: "right" });

  // ── report title
  let y = 41;
  doc.setTextColor(...SLATE_900);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(pdfSafe(metadata.reportType || "Laboratory Report"), margin, y);
  if (metadata.labName) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafe(metadata.labName), margin, y + 5.5);
  }
  y += 11;

  // ── patient + report panels
  const age = ageFrom(patient?.dateOfBirth);
  const halfW = (contentW - 4) / 2;
  const leftEnd = infoPanel(doc, {
    x: margin, y, w: halfW, title: "Patient",
    items: [
      ["Name", patient?.fullName || "Not linked"],
      ["Patient ID", patient ? `#${patient.id}` : null],
      ["CNIC", patient?.cnic],
      ["Gender", patient?.gender],
      ["Age", age != null ? `${age} years` : null],
      ["Blood group", patient?.bloodGroup],
    ],
  });
  const rightEnd = infoPanel(doc, {
    x: margin + halfW + 4, y, w: halfW, title: "Report",
    items: [
      ["Report date", metadata.labDate],
      ["Referred by", metadata.referringPhysician],
      ["Laboratory", metadata.labName],
      ["OCR confidence", result.confidence != null ? `${Math.round(result.confidence)}%` : null],
      ["Source file", sourceFileName],
      ["Digitized on", fmtDate(generatedAt)],
    ],
  });
  y = Math.max(leftEnd, rightEnd) + 6;

  // ── summary tiles
  const counts = { total: rows.length, normal: 0, high: 0, low: 0, unknown: 0 };
  rows.forEach((r) => { counts[r.status in counts ? r.status : "unknown"] += 1; });
  const tiles = [
    ["Total tests", counts.total, SLATE_900, SLATE_100],
    ["Normal", counts.normal, STATUS.normal.text, [236, 253, 245]],
    ["High", counts.high, STATUS.high.text, STATUS.high.fill],
    ["Low", counts.low, STATUS.low.text, STATUS.low.fill],
  ];
  const tileW = (contentW - 3 * 3) / 4;
  tiles.forEach(([label, value, color, fill], i) => {
    const tx = margin + i * (tileW + 3);
    doc.setFillColor(...fill);
    doc.roundedRect(tx, y, tileW, 14, 2, 2, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...color);
    doc.text(String(value), tx + tileW / 2, y + 7, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_500);
    doc.text(label.toUpperCase(), tx + tileW / 2, y + 11.5, { align: "center" });
  });
  y += 20;

  // ── results table
  const flagLowConfidence = !verified;
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 20 },
    head: [["#", "Test", "Result", "Unit", "Reference range", "Status"]],
    body: rows.map((r, i) => {
      const unsure = flagLowConfidence && r.confidence != null && r.confidence < LOW_CONFIDENCE;
      return [
        i + 1,
        pdfSafe(r.testName) + (unsure ? " *" : ""),
        pdfSafe(r.value),
        pdfSafe(r.unit) || "—",
        pdfSafe(r.referenceRange) || "—",
        (STATUS[r.status] || STATUS.unknown).label,
      ];
    }),
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: { top: 2.6, bottom: 2.6, left: 3, right: 3 }, textColor: SLATE_900 },
    headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.5 },
    alternateRowStyles: { fillColor: SLATE_50 },
    columnStyles: {
      0: { cellWidth: 9, textColor: SLATE_400 },
      1: { cellWidth: 58, fontStyle: "bold" },
      2: { cellWidth: 24, fontStyle: "bold" },
      3: { cellWidth: 28, textColor: SLATE_500 },
      4: { cellWidth: 35, textColor: SLATE_500 },
      5: { halign: "center", fontStyle: "bold", fontSize: 7 },
    },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      const status = rows[data.row.index]?.status;
      const style = STATUS[status] || STATUS.unknown;
      if (style.fill) data.cell.styles.fillColor = style.fill;
      if (data.column.index === 5 || (data.column.index === 2 && style.fill)) data.cell.styles.textColor = style.text;
    },
    didDrawPage: () => {
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, pageH - 14, pageW - margin, pageH - 14);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...SLATE_400);
      doc.text(
        "Digitized from an uploaded lab report by OCR. Confirm critical values against the original document.",
        margin,
        pageH - 9,
      );
    },
  });

  let endY = doc.lastAutoTable.finalY + 6;
  if (rows.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_500);
    doc.text("No test results were extracted from this report.", margin, endY + 2);
    endY += 8;
  }
  if (flagLowConfidence && rows.some((r) => r.confidence != null && r.confidence < LOW_CONFIDENCE)) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.5);
    doc.setTextColor(...STATUS.low.text);
    doc.text("* Low OCR confidence — verify this value against the original report.", margin, endY);
  }

  // page numbers (after all pages exist)
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_400);
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 9, { align: "right" });
  }

  const namePart = (patient?.fullName || "Patient").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
  doc.save(`LabReport_${namePart}_${generatedAt.toISOString().slice(0, 10)}.pdf`);
}
