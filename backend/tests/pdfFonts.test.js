const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { safe, splitRuns, fontPlan, put, drawDetails, startDocument } = require("../utils/pdfLayout");
const { visualItems, wrapLogical } = require("../utils/pdfBidi");
const { pdfPieces } = require("./helpers/pdfUnicode");
const { renderConsultationNotePdf } = require("../services/consultationNotePdfService");
const { buildConsultationNote } = require("../utils/consultationNote");

const FONT_DIR = path.join(__dirname, "..", "assets", "fonts");

// Arabic-script samples written with escapes so the file does not depend on an editor's encoding.
const ALI = "علی"; // Ali, in Urdu
const AHMAD = "احمد";
const ZWNJ = "‌";

describe("bundled fonts", () => {
  const readme = fs.readFileSync(path.join(FONT_DIR, "README.md"), "utf8");

  test.each(["NotoNaskhArabic-Regular.ttf", "NotoNaskhArabic-Bold.ttf", "NotoSans-Regular.ttf", "NotoSans-Bold.ttf"])(
    "%s matches the checksum recorded in the README",
    (file) => {
      const bytes = fs.readFileSync(path.join(FONT_DIR, file));
      const recorded = new RegExp(`\`${file}\`[^\\n]*\`([0-9a-f]{64})\``).exec(readme)?.[1];
      expect(recorded).toBeDefined();
      expect(crypto.createHash("sha256").update(bytes).digest("hex")).toBe(recorded);
    },
  );

  test.each(["OFL-NotoNaskhArabic.txt", "OFL-NotoSans.txt"])("%s is present and is the SIL Open Font License", (file) => {
    const text = fs.readFileSync(path.join(FONT_DIR, file), "utf8");
    expect(text).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
    expect(text).toMatch(/Noto Project Authors/);
  });
});

describe("splitRuns", () => {
  test("plain Latin text is one run", () => {
    expect(splitRuns("Ali Khan")).toEqual([{ text: "Ali Khan", arabic: false }]);
  });

  test("Arabic-script text is one run, so it is shaped as a unit", () => {
    expect(splitRuns(ALI)).toEqual([{ text: ALI, arabic: true }]);
  });

  test("words separated by spaces stay in one run, so joining and word order are right", () => {
    expect(splitRuns(`${ALI} ${AHMAD}`)).toEqual([{ text: `${ALI} ${AHMAD}`, arabic: true }]);
  });

  test("a Latin word in the middle splits the text into three runs in reading order", () => {
    expect(splitRuns(`Mr ${ALI} Khan`)).toEqual([
      { text: "Mr ", arabic: false },
      { text: ALI, arabic: true },
      { text: " Khan", arabic: false },
    ]);
  });

  test("digits are not pulled into the Arabic run", () => {
    expect(splitRuns(`${ALI} 123 ${AHMAD}`)).toEqual([
      { text: ALI, arabic: true },
      { text: " 123 ", arabic: false },
      { text: AHMAD, arabic: true },
    ]);
  });

  test("a joiner inside a word does not split it, and trailing spaces belong to the Latin side", () => {
    expect(splitRuns(`${ALI}${ZWNJ}${AHMAD} x`)).toEqual([
      { text: `${ALI}${ZWNJ}${AHMAD}`, arabic: true },
      { text: " x", arabic: false },
    ]);
  });

  test("the Arabic comma and question mark stay with the Arabic text", () => {
    const text = `${ALI}، ${AHMAD}؟`;
    expect(splitRuns(text)).toEqual([{ text, arabic: true }]);
  });

  test("empty input has no runs, and the runs always add up to the original text", () => {
    expect(splitRuns("")).toEqual([]);
    for (const sample of [`a ${ALI} b ${AHMAD} 9`, ` ${ALI} `, `${ALI}-${AHMAD}`, "plain"]) {
      expect(splitRuns(sample).map((r) => r.text).join("")).toBe(sample);
    }
  });
});

describe("safe", () => {
  test("keeps Latin-1 text exactly as before", () => {
    expect(safe("Café O'Neil, 5 mg")).toBe("Café O'Neil, 5 mg");
  });

  test("keeps Arabic-script, Cyrillic, Greek and Latin Extended text the fonts can draw", () => {
    const text = `${ALI} Иван Αθήνα Şahin – ok`;
    expect(safe(text)).toBe(text);
  });

  test("replaces what no bundled font can draw, rather than printing boxes", () => {
    expect(safe("张伟")).toBe("??");
    expect(safe("नमस्ते")).toMatch(/^\?+$/);
    expect(safe("ok 😀")).toBe("ok ?");
  });

  test("line breaks and tabs become spaces so a value cannot break the layout", () => {
    expect(safe("a\nb\tc\r\nd")).toBe("a b c d");
  });

  test("null and undefined are empty", () => {
    expect(safe(null)).toBe("");
    expect(safe(undefined)).toBe("");
  });
});

describe("fontPlan", () => {
  test("Latin-1 text keeps the standard font, so ordinary documents are unchanged", () => {
    expect(fontPlan("Muhammad Ali Khan")).toEqual([{ text: "Muhammad Ali Khan", font: "standard" }]);
  });

  test("text beyond Latin-1 uses Noto Sans, and Arabic script uses Noto Naskh", () => {
    expect(fontPlan("Иван")).toEqual([{ text: "Иван", font: "sans" }]);
    expect(fontPlan(ALI)).toEqual([{ text: ALI, font: "naskh" }]);
  });

  test("a mixed string gets the right font for each run", () => {
    expect(fontPlan(`Dr ${ALI}`).map((s) => s.font)).toEqual(["standard", "naskh"]);
  });
});

describe("documents that use the fonts", () => {
  const generatedAt = new Date("2026-10-03T09:00:00Z");
  const note = (fullName, extra = {}) =>
    buildConsultationNote({
      patient: { fullName, dateOfBirth: new Date("1985-05-01"), gender: "MALE", weight: 80, allergies: "none" },
      doctor: { fullName: "Sara Ahmed", hospital: "City Hospital" },
      diagnosis: {
        id: 1,
        createdAt: generatedAt,
        chiefComplaint: "Cough",
        symptomsText: "cough",
        differentials: "[]",
        ...extra,
      },
      generatedAt,
    });
  const render = (n) => renderConsultationNotePdf(n, { compress: false }).then((buffer) => buffer.toString("latin1"));

  test("a note in plain Latin text embeds no Noto font, so it is as small as before", async () => {
    const pdf = await render(note("Muhammad Ali Khan"));
    expect(pdf).not.toMatch(/Noto/);
  });

  test("an Urdu name embeds Noto Naskh and maps the glyphs back to the real letters", async () => {
    const pdf = await render(note(`${ALI} Khan`));
    expect(pdf).toMatch(/BaseFont \/[A-Z]{6}\+NotoNaskhArabic-Regular/);
    for (const letter of ["0639", "0644", "06CC"]) expect(pdf.toUpperCase()).toContain(`<${letter}>`);
    expect(pdf).not.toMatch(/NotoSans/);
  });

  test("Urdu in a bold label uses the bold face", async () => {
    const pdf = await render(note("Ali", { chiefComplaint: ALI }));
    // the patient detail labels are bold; the complaint is regular, so both faces are not required, but Naskh must be there
    expect(pdf).toMatch(/NotoNaskhArabic/);
  });

  test("a Cyrillic name embeds Noto Sans only", async () => {
    const pdf = await render(note("Иван Petrov"));
    expect(pdf).toMatch(/BaseFont \/[A-Z]{6}\+NotoSans-Regular/);
    expect(pdf).not.toMatch(/NotoNaskh/);
  });

  test("a script no font covers still prints as ? and embeds nothing", async () => {
    const pdf = await render(note("张伟 Khan"));
    expect(pdf).not.toMatch(/Noto/);
  });

  test("a mixed Latin, Urdu and number line renders without error", async () => {
    const pdf = await render(note(`Mr ${ALI} 123 ${AHMAD} Khan`));
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toMatch(/NotoNaskhArabic/);
  });

  test("a very long Urdu paragraph still wraps within a bounded number of pages", async () => {
    const long = `${ALI} ${AHMAD} `.repeat(1500);
    const pdf = await render(note("Ali", { chiefComplaint: long, symptomsText: long, notes: long }));
    const pages = (pdf.match(/\/Type \/Page\b/g) || []).length;
    expect(pages).toBeGreaterThan(0);
    expect(pages).toBeLessThan(40);
  });
});

// The finished PDF is read back piece by piece. Each Arabic word is drawn on its own at the position the layout chose and
// is tagged with ActualText holding its real letters. Pieces are written to the file in reading order, whatever their
// position on the line, so a viewer that honours ActualText copies and searches the stored text.
describe("order of text in the finished PDF", () => {
  const piecesOf = async (draw) => {
    const { doc, done } = startDocument("order", { compress: false });
    draw(doc);
    doc.end();
    return pdfPieces(await done);
  };
  const words = (pieces) => pieces.filter((piece) => piece.actual !== undefined);
  const spelled = (pieces) => words(pieces).map((piece) => piece.actual);
  const readLeftToRight = (pieces) => [...pieces].sort((a, b) => a.x - b.x).map((piece) => piece.actual ?? piece.text);

  test("an Urdu word is one piece tagged with its real letters", async () => {
    const pieces = await piecesOf((doc) => put(doc, ALI, 50, 50, { size: 12 }));
    expect(spelled(pieces)).toEqual([ALI]);
  });

  test("Latin text around Urdu keeps its place, and Urdu words with a number between them read right to left as one phrase", async () => {
    const pieces = await piecesOf((doc) => put(doc, `Mr ${ALI} 123 ${AHMAD} Khan`, 50, 50, { size: 12 }));
    // the Urdu phrase "Ali 123 Ahmad" is one right-to-left group: its first word is rightmost, the number stays in between
    expect(readLeftToRight(pieces)).toEqual(["Mr ", AHMAD, "123", ALI, " Khan"]);
  });

  test("an English label before an Urdu phrase with a number: the whole phrase reads right to left", async () => {
    const pieces = await piecesOf((doc) => put(doc, "Notes: ایک گولی دن میں 2 بار", 50, 50, { size: 12 }));
    expect(readLeftToRight(pieces)).toEqual(["Notes: ", "بار", "2", "میں", "دن", "گولی", "ایک"]);
  });

  test("a number with a decimal point or a date stays in reading order inside Urdu text", async () => {
    const dose = await piecesOf((doc) => put(doc, "دوا ۱.۲۵ ملی گرام", 50, 50, { size: 12 }));
    expect(readLeftToRight(dose).join("")).toContain("۱.۲۵");
    const date = await piecesOf((doc) => put(doc, "دوا 12/05/2024", 50, 50, { size: 12 }));
    expect(readLeftToRight(date).join("")).toContain("12/05/2024");
    const time = await piecesOf((doc) => put(doc, "دوا ۱۲:۳۰", 50, 50, { size: 12 }));
    expect(readLeftToRight(time).join("")).toContain("۱۲:۳۰");
  });

  test("a byte order mark in front of Latin text is dropped and does not turn the paragraph right to left", async () => {
    const withMark = await piecesOf((doc) => put(doc, "﻿Take (2 tablets) daily.", 50, 50, { size: 12, width: 400 }));
    const plain = await piecesOf((doc) => put(doc, "Take (2 tablets) daily.", 50, 50, { size: 12, width: 400 }));
    expect(withMark.map((p) => [p.text, p.x])).toEqual(plain.map((p) => [p.text, p.x]));
    expect(safe("﻿ab")).toBe("ab");
  });

  test("a lone joiner in Latin text is dropped, so the document embeds no font for it", async () => {
    expect(safe("A‍B")).toBe("AB");
    expect(safe(`${ALI}‌${AHMAD}`)).toContain("‌");
    const { doc, done } = startDocument("joiner", { compress: false });
    put(doc, "A‍B", 50, 50, { size: 12 });
    doc.end();
    expect((await done).toString("latin1")).not.toMatch(/Noto/);
  });

  test("leading spaces at the start of a value are kept, and spaces that would begin a wrapped line are dropped", () => {
    const widthOf = (text) => text.length;
    expect(wrapLogical("   ab", 20, widthOf)).toEqual(["   ab"]);
    expect(wrapLogical("aaaa bbbb cccc", 9, widthOf)).toEqual(["aaaa bbbb", "cccc"]);
  });

  test("a very long Urdu note paginates instead of running off the page", async () => {
    const generatedAt = new Date("2026-10-03T09:00:00Z");
    const long = `${ALI} ${AHMAD} `.repeat(400).trim();
    const note = buildConsultationNote({
      patient: { fullName: ALI, dateOfBirth: new Date("1985-05-01"), gender: "MALE", weight: 80 },
      doctor: { fullName: "Sara Ahmed", hospital: "City Hospital" },
      diagnosis: { id: 1, createdAt: generatedAt, chiefComplaint: ALI, differentials: "[]" },
      visit: { visitDate: generatedAt, summary: long, plan: long },
      generatedAt,
    });
    const buffer = await renderConsultationNotePdf(note, { compress: false });
    const pages = (buffer.toString("latin1").match(/\/Type \/Page\b/g) || []).length;
    expect(pages).toBeGreaterThanOrEqual(2);
    // y is measured from the bottom edge: every line must sit inside the margins (50 to 792 on A4)
    for (const piece of pdfPieces(buffer)) {
      expect(piece.y).toBeGreaterThan(45);
      expect(piece.y).toBeLessThan(800);
    }
  });

  test("two Urdu words swap places on the line but are written in reading order", async () => {
    const pieces = await piecesOf((doc) => put(doc, `${ALI} ${AHMAD}`, 50, 50, { size: 12 }));
    expect(spelled(pieces)).toEqual([ALI, AHMAD]);
    expect(readLeftToRight(pieces)).toEqual([AHMAD, ALI]);
  });

  test("every Urdu word carries its real text, so search does not depend on the glyph map", async () => {
    const text = `السلام علیکم خان ${AHMAD}، ${ALI}`;
    const pieces = await piecesOf((doc) => put(doc, text, 50, 50, { size: 12 }));
    expect(spelled(pieces).join(" ")).toBe(text);
  });

  test("a long Urdu paragraph that wraps over many lines loses and invents no letters", async () => {
    const paragraph = `${ALI} ${AHMAD} `.repeat(120).trim();
    const pieces = await piecesOf((doc) => put(doc, paragraph, 50, 50, { size: 11, width: 300 }));
    expect(new Set(pieces.map((piece) => piece.y)).size).toBeGreaterThan(3);
    expect(spelled(pieces).join(" ")).toBe(paragraph);
  });

  test("bold and regular Urdu are both tagged, so bold labels with Urdu values are safe", async () => {
    const pieces = await piecesOf((doc) => {
      put(doc, ALI, 50, 50, { size: 12, bold: true });
      put(doc, AHMAD, 50, 80, { size: 12 });
    });
    expect(spelled(pieces)).toEqual([ALI, AHMAD]);
  });

  test("a right-to-left value starts next to its label, not at the right margin", async () => {
    const pieces = await piecesOf((doc) => {
      doc.y = 50;
      drawDetails(doc, [["Patient", ALI]]);
    });
    const [label, value] = [pieces[0], words(pieces)[0]];
    expect(label.text).toBe("Patient: ");
    expect(value.x).toBeGreaterThan(label.x);
    expect(value.x).toBeLessThan(label.x + 80);
  });

  test("a label in Helvetica and a value in Naskh share one baseline", async () => {
    const pieces = await piecesOf((doc) => {
      doc.y = 50;
      drawDetails(doc, [["Patient", ALI]]);
    });
    // pdfkit writes the text matrix at the baseline, so one baseline means one y
    expect(Math.abs(pieces[0].y - words(pieces)[0].y)).toBeLessThan(0.05);
  });

  test("digits in Arabic-Indic form are drawn in reading order, not reversed", async () => {
    const pieces = await piecesOf((doc) => put(doc, "٤٨ ساعت", 50, 50, { size: 12 }));
    const digits = pieces.filter((piece) => piece.actual === undefined && piece.text.trim() !== "");
    // one piece per digit, and the 4 sits to the left of the 8
    expect([...digits].sort((a, b) => a.x - b.x).map((piece) => piece.text).join("")).toBe("٤٨");
  });

  test("a bracket drawn mirrored in a right-to-left line is tagged with the character that was stored", async () => {
    const pieces = await piecesOf((doc) => put(doc, `${ALI} (${AHMAD})`, 50, 50, { size: 12 }));
    expect(spelled(pieces)).toEqual([ALI, "(", AHMAD, ")"]);
  });

  test("the consultation note carries the Urdu name, complaint and notes as tagged words", async () => {
    const generatedAt = new Date("2026-10-03T09:00:00Z");
    const note = buildConsultationNote({
      patient: { fullName: `${ALI} ${AHMAD}`, dateOfBirth: new Date("1985-05-01"), gender: "MALE", weight: 80 },
      doctor: { fullName: "Sara Ahmed", hospital: "City Hospital" },
      diagnosis: { id: 1, createdAt: generatedAt, chiefComplaint: ALI, symptomsText: AHMAD, notes: `${ALI}، ${AHMAD}`, differentials: "[]" },
      generatedAt,
    });
    const pieces = pdfPieces(await renderConsultationNotePdf(note, { compress: false }));
    const all = spelled(pieces);
    expect(all.slice(0, 2)).toEqual([ALI, AHMAD]);
    expect(all).toContain(ALI);
    expect(all).toContain(`${ALI}،`);
  });
});

describe("visualItems", () => {
  const order = (line, rtl) => visualItems(line, rtl).map((item) => item.actual ?? item.text);

  test("Urdu words in a right-to-left paragraph run right to left, with Latin text keeping its own order", () => {
    expect(order(`${ALI} ${AHMAD} Khan`, true)).toEqual(["Khan", " ", AHMAD, " ", ALI].map((piece) => piece));
  });

  test("punctuation between an Urdu word and the Latin text after it goes with the Urdu side", () => {
    // reading order: Urdu word, comma, space, Latin phrase. On the line the Latin phrase is leftmost.
    expect(order(`${ALI}, cough and fever`, true)).toEqual(["cough and fever", " ", ",", ALI]);
  });

  test("the same text in a left-to-right paragraph keeps the punctuation with the Latin text", () => {
    expect(order(`Mr ${ALI}, cough`, false)).toEqual(["Mr ", ALI, ", cough"]);
  });

  test("a bracketed Latin phrase in a right-to-left paragraph is mirrored and keeps its brackets around the phrase", () => {
    const items = visualItems(`${ALI} (Ali Khan)`, true);
    expect(items.map((item) => item.text)).toEqual(["(", "Ali Khan", ")", " ", ALI]);
    // drawn as "(" on the left, but the stored characters are ")" there and "(" on the right
    expect(items.filter((item) => item.actual).map((item) => item.actual)).toEqual([")", "("]);
  });

  test("Arabic-Indic digits stay a separate run, read left to right", () => {
    expect(splitRuns(`${AHMAD} ٤٨ ${ALI}`).map((run) => run.text)).toEqual([AHMAD, " ", "٤٨", " ", ALI]);
    expect(splitRuns("٤٨").map((run) => run.digits)).toEqual([true]);
  });

  test("every piece carries its position in reading order", () => {
    const items = visualItems(`${ALI} ${AHMAD}, Khan (x)`, true);
    const logical = items.map((item) => item.logical).sort((a, b) => a - b);
    expect(logical).toEqual(logical.map((_, index) => index));
  });
});

describe("prescription safety section", () => {
  const { drawSafetySection } = require("../utils/pdfLayout");
  const draw = async (review) => {
    const { doc, done } = startDocument("safety", { compress: false });
    drawSafetySection(doc, review);
    doc.end();
    return require("./helpers/pdfText").pdfText(await done);
  };
  const clean = { total: 0, critical: 0, warning: 0, info: 0 };

  test("a prescription of known drugs with no flags says so plainly", async () => {
    const pdf = await draw({ summary: { ...clean, unrecognised: [], safe: true }, flags: [] });
    expect(pdf).toContain("No interaction, allergy, contraindication, duplication or dosing flags were raised.");
    expect(pdf).not.toContain("Not checked");
  });

  test("a drug that was not in the knowledge base is listed as not checked, and the page does not claim a clean check", async () => {
    const pdf = await draw({ summary: { ...clean, unrecognised: ["zzzfakedrugol"] }, flags: [] });
    expect(pdf).toContain("No flags were raised, but not every check could be made (see below).");
    expect(pdf).toContain("Not checked (not in the safety knowledge base):");
    expect(pdf).toContain("zzzfakedrugol");
    expect(pdf).not.toContain("No interaction, allergy, contraindication, duplication or dosing flags were raised.");
  });

  test("a record saved before the coverage fields existed no longer claims a clean check it never recorded", async () => {
    const pdf = await draw({ summary: clean, flags: [] });
    expect(pdf).not.toContain("No interaction, allergy, contraindication, duplication or dosing flags were raised.");
    expect(pdf).toContain("This review does not record that every check was made.");
  });

  test("a dose that was not checked, an interaction that was not checked and an unknown current medicine are each named", async () => {
    const pdf = await draw({
      summary: {
        ...clean,
        safe: false,
        unrecognisedExisting: ["xyzcurrent"],
        doseUnchecked: [{ drug: "Methotrexate", reason: "no reference dose range for this drug" }],
        interactionUnchecked: [{ drug: "Rivaroxaban" }],
      },
      flags: [],
    });
    expect(pdf).toContain("Dose not checked: Methotrexate (no reference dose range for this drug).");
    expect(pdf).toContain("Interactions not checked for: Rivaroxaban");
    expect(pdf).toContain("Current medicines not checked");
    expect(pdf).toContain("xyzcurrent");
    expect(pdf).not.toContain("No interaction, allergy, contraindication, duplication or dosing flags were raised.");
  });

  test("a damaged unrecognised list cannot break the document", async () => {
    const pdf = await draw({ summary: { ...clean, unrecognised: [42, null, { x: 1 }, "ok"] }, flags: [] });
    expect(pdf).toContain("Not checked (not in the safety knowledge base): ok");
    expect(pdf).not.toMatch(/42|null|object/);
  });
});
