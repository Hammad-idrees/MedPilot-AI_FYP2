const { ageInYears } = require("../utils/labFlagging");
const {
  put,
  parseJson,
  asDrugList,
  asReview,
  startDocument,
  drawLetterhead,
  drawTitle,
  drawDetails,
  drawDrugTable,
  drawSafetySection,
  drawSignatureAndFooter,
  MARGIN,
} = require("../utils/pdfLayout");

const DISCLAIMER =
  "Generated with decision-support software for academic demonstration. The prescribing physician is solely responsible for this prescription.";

// Builds a printable prescription and resolves with the PDF bytes.
function renderPrescriptionPdf({ record, patient, doctor }, options) {
  const { doc, done } = startDocument(`Prescription ${record.id}`, options);

  const drugs = asDrugList(parseJson(record.drugs, []));
  const review = asReview(parseJson(record.safetyReview, null));
  const age = ageInYears(patient.dateOfBirth, record.createdAt);

  drawLetterhead(doc, doctor.hospital);
  drawTitle(doc, "Prescription", `No. ${record.id}  |  ${record.createdAt.toISOString().slice(0, 10)}`);
  drawDetails(doc, [
    ["Patient", patient.fullName],
    ["Age / sex", `${age} yrs / ${patient.gender.toLowerCase()}`],
    ["Weight", patient.weight ? `${patient.weight} kg` : "not recorded"],
    ["Allergies", patient.allergies || "none recorded"],
    ["Prescriber", `Dr. ${doctor.fullName}`],
  ]);

  doc.moveDown(1);
  drawDrugTable(doc, drugs);
  if (record.notes) {
    doc.moveDown(0.8);
    put(doc, `Notes: ${record.notes}`, MARGIN, doc.y, { size: 10, color: "#0f172a" });
  }
  drawSafetySection(doc, review);
  drawSignatureAndFooter(doc, doctor.fullName, DISCLAIMER);

  doc.end();
  return done;
}

module.exports = { renderPrescriptionPdf };
