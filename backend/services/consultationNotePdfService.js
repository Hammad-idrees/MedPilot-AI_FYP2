const {
  safe,
  startDocument,
  drawLetterhead,
  drawTitle,
  drawDetails,
  drawSectionHeading,
  drawParagraph,
  drawBullets,
  drawTable,
  drawDrugTable,
  drawSafetySection,
  drawSignatureAndFooter,
} = require("../utils/pdfLayout");

const DISCLAIMER =
  "Generated with decision-support software for academic demonstration. The treating physician is solely responsible for the content and for all clinical decisions.";

const isoDate = (date) => (date ? new Date(date).toISOString().slice(0, 10) : "");

const DIFFERENTIAL_COLUMNS = [
  { label: "#", width: 30 },
  { label: "Possible diagnosis", width: 270 },
  { label: "Confidence", width: 90 },
  { label: "Urgency", width: 90 },
];

const RESULT_COLUMNS = [
  { label: "Test", width: 200 },
  { label: "Result", width: 120 },
  { label: "Flag", width: 100 },
  { label: "Date", width: 80 },
];

function drawPresenting(doc, presenting) {
  if (!presenting) return;
  drawSectionHeading(doc, "Presenting complaint");
  drawParagraph(doc, presenting.complaint);
  if (presenting.symptoms) {
    doc.moveDown(0.3);
    drawParagraph(doc, `Symptoms: ${presenting.symptoms}`, { color: "#475569", size: 9.5 });
  }
  if (presenting.notes) {
    doc.moveDown(0.3);
    drawParagraph(doc, `Doctor's notes: ${presenting.notes}`, { color: "#475569", size: 9.5 });
  }
}

// The likelihood band shown to doctors as High / Medium / Low, otherwise an older record's percentage ("78%").
const BAND_TEXT = { high: "High", moderate: "Medium", low: "Low" };
function likelihoodText(d) {
  if (BAND_TEXT[d.likelihood]) return BAND_TEXT[d.likelihood];
  if (d.confidence === null) return "-";
  if (!d.fromModel) return `${d.confidence}%`;
  // a model probability is never written as certain
  const shown = d.confidence >= 100 ? ">99" : d.confidence <= 0 ? "<1" : String(d.confidence);
  return `${shown}% (model)`;
}

function drawDifferentials(doc, note) {
  if (note.differentials.length === 0 && note.urgentFlags.length === 0) return;
  const fromModel = note.differentials.some((d) => d.fromModel);
  drawSectionHeading(doc, fromModel ? "Differential diagnosis (statistical model)" : "Differential diagnosis (AI-assisted)");
  drawParagraph(doc, note.differentialsNote, { italic: true, color: "#64748b", size: 8.5 });
  doc.moveDown(0.4);
  if (note.differentials.length > 0) {
    drawTable(
      doc,
      DIFFERENTIAL_COLUMNS,
      note.differentials.map((d) => [d.rank, d.diagnosis, likelihoodText(d), d.urgency || "-"]),
    );
  }
  if (note.urgentFlags.length > 0) {
    doc.moveDown(0.5);
    drawParagraph(doc, "Urgent flags raised:", { color: "#b91c1c", size: 9.5 });
    drawBullets(doc, note.urgentFlags);
  }
}

function drawAbnormalResults(doc, results) {
  if (results.length === 0) return;
  drawSectionHeading(doc, "Abnormal results (recent)");
  drawTable(
    doc,
    RESULT_COLUMNS,
    results.map((r) => [r.testName, `${r.value} ${r.unit}`.trim(), r.flag, isoDate(r.date)]),
  );
}

function drawVisit(doc, visit) {
  if (!visit) return;
  drawSectionHeading(doc, `Examination and plan (${isoDate(visit.date)})`);
  drawParagraph(doc, visit.summary);
  if (visit.plan) {
    doc.moveDown(0.3);
    drawParagraph(doc, `Plan: ${visit.plan}`);
  }
}

function drawPrescription(doc, prescription) {
  if (!prescription) return;
  drawSectionHeading(doc, `Prescription no. ${prescription.id} (${isoDate(prescription.date)})`);
  if (prescription.drugs.length > 0) drawDrugTable(doc, prescription.drugs);
  else drawParagraph(doc, "No medications recorded.", { italic: true });
  if (prescription.notes) {
    doc.moveDown(0.4);
    drawParagraph(doc, `Notes: ${prescription.notes}`);
  }
  drawSafetySection(doc, prescription.review);
}

// Resolves with the PDF bytes of a consultation note built by utils/consultationNote.
function renderConsultationNotePdf(note, options) {
  const { doc, done } = startDocument(`Consultation note ${isoDate(note.generatedAt)}`, options);

  drawLetterhead(doc, note.doctor.hospital);
  drawTitle(doc, "Consultation note", isoDate(note.generatedAt));
  drawDetails(doc, [
    ["Patient", note.patient.fullName],
    ["Age / sex", `${note.patient.age} yrs / ${note.patient.sex}`],
    ["Weight", note.patient.weight ? `${note.patient.weight} kg` : "not recorded"],
    ["Allergies", note.patient.allergies],
    ["Chronic conditions", note.patient.chronicDiseases],
    ["Current medications", note.patient.currentMedications],
    ["Physician", `Dr. ${note.doctor.fullName}`],
  ]);

  if (note.vitals.length > 0) {
    drawSectionHeading(doc, `Vitals (${isoDate(note.vitalsRecordedAt)})`);
    drawDetails(doc, note.vitals);
  }
  drawPresenting(doc, note.presenting);
  drawDifferentials(doc, note);
  drawAbnormalResults(doc, note.abnormalResults);
  drawVisit(doc, note.visit);
  drawPrescription(doc, note.prescription);
  drawSignatureAndFooter(doc, safe(note.doctor.fullName), DISCLAIMER);

  doc.end();
  return done;
}

module.exports = { renderConsultationNotePdf };
