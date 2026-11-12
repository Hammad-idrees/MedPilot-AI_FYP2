// Reads the text of an uncompressed pdfkit document back as Unicode, piece by piece in the order the pieces are written to
// the file, including text in embedded TrueType fonts (where the file holds glyph ids, not letters). Each embedded font
// carries a ToUnicode map from glyph id to character, which is what a PDF viewer uses to copy text out.
//
// A piece is { text, x, y, actual }: `text` is what the glyphs map to, in drawn order (the first glyph is the leftmost, so
// a correctly shaped Arabic word reads backwards), `x` and `y` are where it starts, and `actual` is the ActualText of the
// marked-content span around it (what a viewer copies instead of the glyph map), or undefined. Two Urdu letters that share
// a glyph (hah and khah) share one entry in the glyph map, so `text` is only reliable for letters without that ambiguity;
// `actual` always is.
function pdfPieces(buffer) {
  const source = Buffer.from(buffer).toString("latin1");

  const objects = new Map();
  for (const match of source.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) objects.set(Number(match[1]), match[2]);

  // glyph id -> text, per Type0 font object
  const toUnicode = new Map();
  for (const [id, body] of objects) {
    if (!/\/Subtype \/Type0/.test(body)) continue;
    const cmapRef = /\/ToUnicode (\d+) 0 R/.exec(body);
    if (!cmapRef) continue;
    const cmap = objects.get(Number(cmapRef[1])) || "";
    const map = new Map();
    for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const [, gid, uni] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(parseInt(gid, 16), decodeUtf16(uni));
    }
    for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      // pdfkit writes ranges as <first> <last> [<char> <char> ...]; the <first> <last> <start> form is handled too
      for (const [, from, , list] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]*)\]/g)) {
        [...list.matchAll(/<([0-9a-fA-F]+)>/g)].forEach(([, uni], offset) => map.set(parseInt(from, 16) + offset, decodeUtf16(uni)));
      }
      // the arrays are removed first, or three neighbouring characters inside one would be read as a range
      const withoutArrays = block[1].replace(/\[[^\]]*\]/g, " ");
      for (const [, from, to, uni] of withoutArrays.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
        for (let g = parseInt(from, 16), cp = parseInt(uni, 16); g <= parseInt(to, 16); g += 1, cp += 1) map.set(g, String.fromCodePoint(cp));
      }
    }
    toUnicode.set(id, map);
  }

  // font resource name (F3) -> Type0 object id, from the page's /Font dictionary
  const fontByName = new Map();
  for (const body of objects.values()) {
    const dictionary = /\/Font <<([\s\S]*?)>>/.exec(body);
    if (!dictionary) continue;
    for (const [, name, ref] of dictionary[1].matchAll(/\/(F\d+) (\d+) 0 R/g)) fontByName.set(name, Number(ref));
  }

  const pieces = [];
  let current = null;
  let position = { x: 0, y: 0 };
  // inside a marked-content span with ActualText: one word, which pdfkit may write as several runs (marks and dots are
  // positioned on their own), so the runs are joined into one piece that starts where the first run starts
  let span = null;
  const tokens = /\/ActualText \(((?:\\[\s\S]|[^\\)])*)\)|(-?[\d.]+) (-?[\d.]+) Tm|\/(F\d+) [\d.]+ Tf|\[((?:<[0-9a-fA-F]*>|[-\d.\s])*)\]\s*TJ|\bEMC\b/g;
  for (const token of source.matchAll(tokens)) {
    if (token[1] !== undefined) {
      span = { actual: decodePdfString(token[1]), text: "", start: null };
    } else if (token[2] !== undefined) {
      position = { x: Number(token[2]), y: Number(token[3]) };
      if (span && !span.start) span.start = position;
    } else if (token[4]) {
      current = fontByName.get(token[4]);
    } else if (token[5] !== undefined) {
      const map = toUnicode.get(current);
      const hexes = [...token[5].matchAll(/<([0-9a-fA-F]*)>/g)].map(([, hex]) => hex);
      const text = map
        ? hexes.flatMap((hex) => hex.match(/.{4}/g) || []).map((gid) => map.get(parseInt(gid, 16)) ?? "�").join("")
        : hexes.map((hex) => Buffer.from(hex, "hex").toString("latin1")).join("");
      if (span) span.text += text;
      else pieces.push({ text, x: position.x, y: position.y });
    } else if (span) {
      pieces.push({ text: span.text, x: span.start.x, y: span.start.y, actual: span.actual });
      span = null;
    }
  }
  return pieces;
}

const pdfUnicodeLines = (buffer) => pdfPieces(buffer).map((piece) => piece.text);

// A PDF text string with a byte order mark (FE FF) is UTF-16BE; one without is plain Latin text (pdfkit writes pure ASCII
// that way). The literal escapes a few characters with a backslash.
function decodePdfString(literal) {
  const escapes = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
  const bytes = Buffer.from(literal.replace(/\\([nrtbf()\\])/g, (_, ch) => escapes[ch] ?? ch), "latin1");
  if (!(bytes[0] === 0xfe && bytes[1] === 0xff)) return bytes.toString("latin1");
  let out = "";
  for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes.readUInt16BE(i));
  return out;
}

function decodeUtf16(hex) {
  let out = "";
  for (let i = 0; i < hex.length; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  return out;
}

module.exports = { pdfUnicodeLines, pdfPieces };
