const zlib = require("node:zlib");

// A downloaded PDF has Flate-compressed page content, so searching the raw bytes finds nothing.
// Returns the file as latin1 text with every compressed stream replaced by its inflated content.
function pdfSource(buffer) {
  const raw = Buffer.from(buffer);
  const source = raw.toString("latin1");
  const parts = [];
  let cursor = 0;
  for (const match of source.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = source.indexOf("endstream", start);
    if (end < 0 || start < cursor) continue;
    parts.push(source.slice(cursor, start));
    try {
      parts.push(zlib.inflateSync(raw.subarray(start, end)).toString("latin1"));
    } catch {
      parts.push(source.slice(start, end)); // not Flate (an image or font file): keep as is
    }
    cursor = end;
  }
  parts.push(source.slice(cursor));
  return parts.join("");
}

// `text` as pdfkit writes it into an ActualText entry: a literal string of the BOM and the UTF-16BE bytes, read as latin1.
const actualText = (text) => Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, "utf16le").swap16()]).toString("latin1");

module.exports = { pdfSource, actualText };
