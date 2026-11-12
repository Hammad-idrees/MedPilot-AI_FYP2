// Line layout for text that mixes Arabic script (right to left) with Latin text (left to right). Pure functions: they know
// nothing about PDFs, only about strings and a function that measures them, so they can be tested directly.
//
// Why this exists: fontkit shapes and reverses a single Arabic word correctly, but pdfkit lays text out one space-separated
// piece at a time, in logical order, and leaves the space on the wrong side of each reversed piece. A phrase of two Urdu
// words therefore came out with the words in the wrong order. Here the order is decided per line and each word is drawn
// on its own. Which pieces read right to left, and in what order, comes from the Unicode bidirectional algorithm
// (bidi-js); this file only cuts a line into pieces that each have one direction.
const bidiFactory = require("bidi-js");

const bidi = bidiFactory();

// Arabic, Arabic Supplement, Arabic Extended-A, and the presentation forms up to U+FEFC. U+FEFF (byte order mark) sits
// just above the last of them and is not a letter.
const ARABIC_SCRIPT = [
  [0x0600, 0x06ff],
  [0x0750, 0x077f],
  [0x08a0, 0x08ff],
  [0xfb50, 0xfdff],
  [0xfe70, 0xfefc],
];
const ZERO_WIDTH_JOINERS = new Set([0x200c, 0x200d]);

const isArabicScript = (cp) => ARABIC_SCRIPT.some(([from, to]) => cp >= from && cp <= to);
// Arabic-Indic and Persian digits (and their decimal and thousands marks). They sit in the Arabic block but read left to
// right even inside Arabic text, so they must not be shaped (and reversed) together with the letters around them.
const isArabicDigit = (cp) => (cp >= 0x660 && cp <= 0x669) || (cp >= 0x6f0 && cp <= 0x6f9) || cp === 0x66b || cp === 0x66c;
const isArabicLetter = (cp) => isArabicScript(cp) && !isArabicDigit(cp);
// Spaces and joiners may sit inside an Arabic run; digits and Latin letters may not.
const isGlue = (cp) => cp === 0x20 || cp === 0xa0 || ZERO_WIDTH_JOINERS.has(cp);

const hasArabic = (text) => [...String(text ?? "")].some((ch) => isArabicScript(ch.codePointAt(0)));

// Splits text into runs in reading order: maximal Arabic-script runs (with the spaces and joiners between their
// letters), runs of Arabic digits, and everything else. Each Arabic run must be shaped as a unit so its letters join
// correctly; digit runs are drawn in the Arabic font but never reversed.
function splitRuns(text) {
  const chars = [...String(text ?? "")];
  const runs = [];
  let plain = "";
  const pushPlain = () => {
    if (plain) runs.push({ text: plain, arabic: false });
    plain = "";
  };
  let i = 0;
  while (i < chars.length) {
    const first = chars[i].codePointAt(0);
    if (isArabicDigit(first)) {
      let k = i;
      while (k < chars.length && isArabicDigit(chars[k].codePointAt(0))) k += 1;
      pushPlain();
      runs.push({ text: chars.slice(i, k).join(""), arabic: false, digits: true });
      i = k;
      continue;
    }
    if (!isArabicScript(first)) {
      plain += chars[i];
      i += 1;
      continue;
    }
    let end = i;
    let k = i;
    while (k < chars.length) {
      const cp = chars[k].codePointAt(0);
      if (isArabicLetter(cp)) {
        k += 1;
        end = k;
      } else if (isGlue(cp)) {
        k += 1;
      } else break;
    }
    pushPlain();
    runs.push({ text: chars.slice(i, end).join(""), arabic: true });
    i = end;
  }
  pushPlain();
  return runs;
}

// The paragraph's direction is that of its first letter: Urdu text is right to left, an English sentence quoting a
// name is left to right. Text with no letters at all is left to right.
function baseIsRtl(text) {
  for (const ch of String(text ?? "")) {
    const cp = ch.codePointAt(0);
    if (isArabicLetter(cp)) return true;
    if (/\p{L}/u.test(ch)) return false;
  }
  return false;
}

// Greedy wrap on spaces, in logical order. `widthOf(string)` measures a string; a single word wider than the line is cut
// into pieces by letters (a table cell can be narrower than one Urdu word). Spaces at the very start of the text are kept
// (a title can begin with a gap); spaces that would begin a wrapped line are dropped.
function wrapLogical(text, maxWidth, widthOf) {
  const lines = [];
  let line = "";
  const flush = () => {
    if (line.trim() !== "") lines.push(line.trimEnd());
    line = "";
  };

  for (const atom of String(text ?? "").split(/( +)/)) {
    if (atom === "") continue;
    const isSpace = atom.trim() === "";
    if (widthOf(line + atom) <= maxWidth) {
      if (!(isSpace && line === "" && lines.length > 0)) line += atom;
      continue;
    }
    if (isSpace) {
      flush();
      continue;
    }
    flush();
    if (widthOf(atom) <= maxWidth) {
      line = atom;
      continue;
    }
    let piece = "";
    for (const ch of atom) {
      if (piece !== "" && widthOf(piece + ch) > maxWidth) {
        lines.push(piece);
        piece = "";
      }
      piece += ch;
    }
    line = piece;
  }
  flush();
  return lines;
}

// One wrapped line as the pieces to draw from left to right.
//
// The Unicode bidirectional algorithm gives every character an embedding level (odd = right to left). A piece is a run of
// characters with one level that can be drawn in one go:
//   - an Arabic word (always at an odd level), which fontkit shapes and reverses by itself;
//   - at an even level, a run of anything else (Latin text, digits, the punctuation and spaces between them), drawn left
//     to right as written;
//   - at an odd level, a single space or punctuation mark, so that a sequence of them can be put in reverse order, with
//     brackets and the like mirrored.
// The pieces are then put in visual order by reversing, from the deepest level down to the lowest odd level, every stretch
// of pieces at that level or deeper (rule L2 of the algorithm).
//
// Each piece carries `logical`, its position in reading order, and `actual` when the glyph drawn is not the character
// stored (a mirrored bracket), so a caller can write text in reading order and keep search and copy-paste correct.
function visualItems(line, rtlParagraph) {
  const text = String(line ?? "");
  if (text === "") return [];
  const { levels } = bidi.getEmbeddingLevels(text, rtlParagraph ? "rtl" : "ltr");

  const atoms = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    const level = levels[i];
    const last = atoms[atoms.length - 1];
    const sameLevel = last && last.level === level;
    const odd = level % 2 === 1;

    if (isArabicLetter(cp) || (ZERO_WIDTH_JOINERS.has(cp) && last?.arabic && sameLevel)) {
      if (last?.arabic && sameLevel) last.text += ch;
      else atoms.push({ text: ch, arabic: true, level });
    } else if (odd) {
      const mirrored = bidi.getMirroredCharacter(ch);
      atoms.push(mirrored ? { text: mirrored, actual: ch, arabic: false, level } : { text: ch, arabic: false, level });
    } else if (sameLevel && !last.arabic) {
      last.text += ch;
    } else {
      atoms.push({ text: ch, arabic: false, level });
    }
    i += ch.length;
  }

  const items = atoms.map((atom, logical) => ({ ...atom, logical, space: atom.text.trim() === "" }));
  const oddLevels = items.map((item) => item.level).filter((level) => level % 2 === 1);
  if (oddLevels.length === 0) return items;

  const order = items.map((_, index) => index);
  const deepest = Math.max(...items.map((item) => item.level));
  for (let level = deepest; level >= Math.min(...oddLevels); level -= 1) {
    for (let start = 0; start < order.length; ) {
      if (items[order[start]].level < level) {
        start += 1;
        continue;
      }
      let end = start;
      while (end + 1 < order.length && items[order[end + 1]].level >= level) end += 1;
      const reversed = order.slice(start, end + 1).reverse();
      order.splice(start, reversed.length, ...reversed);
      start = end + 1;
    }
  }
  return order.map((index) => items[index]);
}

module.exports = { isArabicScript, isArabicDigit, hasArabic, splitRuns, baseIsRtl, wrapLogical, visualItems, ZERO_WIDTH_JOINERS };
