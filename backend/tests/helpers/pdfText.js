// Pulls the printed text out of an uncompressed pdfkit document (standard fonts write text as hex strings in
// TJ arrays). One line of output per text operation, so long wrapped paragraphs are searched by short phrases.
function pdfText(buffer) {
  const source = Buffer.from(buffer).toString("latin1");
  const lines = [];
  for (const [, array] of source.matchAll(/\[(.*?)\]\s*TJ/g)) {
    const pieces = [...array.matchAll(/<([0-9a-fA-F]*)>/g)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"));
    lines.push(pieces.join(""));
  }
  return lines.join("\n");
}

module.exports = { pdfText };
