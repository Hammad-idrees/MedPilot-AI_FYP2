#!/usr/bin/env node
// Prints the SHA-256 hash (base64) of a certificate's public key, which is what Chromium's --ignore-certificate-errors-spki-list expects. Used to make the
// browser tests trust the self-signed DEVELOPMENT certificate and nothing else (e2e/playwright.config.js, E2E_CERT_SPKI).
//
//   node deploy/tls-proxy/cert-spki.js [path-to-certificate]        (default: deploy/certs/fullchain.pem)
//
// Done in Node on purpose: piping the binary public key between openssl commands in Windows PowerShell 5.1 re-encodes the bytes and gives a different (wrong) hash.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const file = process.argv[2] || path.join(__dirname, "..", "certs", "fullchain.pem");
try {
  const certificate = new crypto.X509Certificate(fs.readFileSync(file));
  const spki = certificate.publicKey.export({ type: "spki", format: "der" });
  console.log(crypto.createHash("sha256").update(spki).digest("base64"));
} catch (error) {
  console.error(`Could not read a certificate from ${file} (${error.code || error.message}). Run deploy/make-dev-cert.sh first.`);
  process.exit(1);
}
