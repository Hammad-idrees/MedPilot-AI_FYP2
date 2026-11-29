// Static checks of the TLS terminator's configuration. Run with: node --test deploy/tls-proxy/tls.test.js
// The behaviour itself (versions refused, redirect, headers, address handling) is checked against real containers by deploy/tls-proxy/verify-tls.sh.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8").replace(/\r\n/g, "\n");
const conf = read("deploy", "tls-proxy", "nginx.conf");
const compose = read("docker-compose.yml");

// the two server blocks
const httpsBlock = conf.slice(conf.indexOf("listen 8443"));
const httpBlock = conf.slice(conf.indexOf("listen 8080"), conf.indexOf("listen 8443"));

test("only TLS 1.2 and 1.3 are offered", () => {
  assert.match(conf, /^\s*ssl_protocols\s+TLSv1\.2 TLSv1\.3;/m);
  assert.doesNotMatch(conf, /TLSv1(\.1)?[\s;]|SSLv/);
});

test("the cipher list is authenticated encryption with forward secrecy only", () => {
  const line = conf.match(/^\s*ssl_ciphers\s+([^;]+);/m);
  assert.ok(line, "ssl_ciphers is not set");
  const ciphers = line[1].split(":").map((c) => c.trim());
  assert.ok(ciphers.length >= 4);
  for (const c of ciphers) assert.match(c, /^ECDHE-(ECDSA|RSA)-(AES128-GCM-SHA256|AES256-GCM-SHA384|CHACHA20-POLY1305)$/, `unexpected cipher ${c}`);
  assert.match(conf, /^\s*ssl_prefer_server_ciphers\s+off;/m);
});

test("HSTS is sent on every response, for at least a year", () => {
  const hsts = httpsBlock.match(/add_header\s+Strict-Transport-Security\s+"max-age=(\d+)[^"]*"\s+always;/);
  assert.ok(hsts, "no HSTS header with 'always'");
  assert.ok(Number(hsts[1]) >= 31536000);
  // not only inside a location, where a response from another location would miss it
  const beforeLocation = httpsBlock.slice(0, httpsBlock.indexOf("location /"));
  assert.match(beforeLocation, /Strict-Transport-Security/);
});

test("the nginx version is not announced", () => {
  assert.match(conf, /^\s*server_tokens\s+off;/m);
});

test("plain HTTP only redirects to HTTPS, permanently, and serves nothing else", () => {
  assert.match(httpBlock, /return 301 https:\/\/\$host\$request_uri;/);
  assert.doesNotMatch(httpBlock, /proxy_pass|location/);
});

test("session tickets are off and sessions are cached for a day", () => {
  assert.match(conf, /ssl_session_tickets\s+off;/);
  assert.match(conf, /ssl_session_timeout\s+1d;/);
});

test("the frontend is looked up again every few seconds, so a recreated frontend with a new address does not cause 502s", () => {
  assert.match(conf, /^\s*resolver\s+127\.0\.0\.11\s+valid=\d+s\s+ipv6=off;/m);
  assert.match(conf, /set \$frontend_upstream http:\/\/frontend:8080;/);
  assert.match(conf, /proxy_pass \$frontend_upstream;/);
  assert.doesNotMatch(conf, /proxy_pass\s+http:\/\/frontend/);
});

test("the client's address is written by this proxy, never taken from the request, and the original scheme is passed on", () => {
  assert.match(httpsBlock, /proxy_set_header X-Forwarded-For \$remote_addr;/);
  assert.doesNotMatch(httpsBlock, /\$proxy_add_x_forwarded_for/);
  assert.match(httpsBlock, /proxy_set_header X-Forwarded-Proto https;/);
  assert.match(httpsBlock, /proxy_set_header Host \$host;/);
});

test("the certificate and key are read from /certs", () => {
  assert.match(conf, /ssl_certificate\s+\/certs\/fullchain\.pem;/);
  assert.match(conf, /ssl_certificate_key\s+\/certs\/privkey\.pem;/);
});

// ---------------------------------------------------------------- compose and the certificate script

const tlsBlock = compose.slice(compose.indexOf("\n  tls-proxy:"), compose.indexOf("\n  uptime-probe:") > 0 ? compose.indexOf("\n  # Uptime measurement") : undefined);

test("the TLS proxy restarts by itself, is healthchecked over HTTPS, and mounts the certificates read-only", () => {
  assert.match(tlsBlock, /restart: unless-stopped/);
  assert.match(tlsBlock, /healthcheck:[\s\S]*https:\/\/127\.0\.0\.1:8443\//);
  assert.match(tlsBlock, /\.\/deploy\/certs:\/certs:ro/);
});

test("only the HTTPS and redirect ports are published, and the backend is not reachable through the proxy's ports", () => {
  const ports = [...tlsBlock.matchAll(/^\s+- "([^"]+)"$/gm)].map((m) => m[1]);
  assert.ok(ports.some((p) => p.endsWith(":8443")));
  assert.ok(ports.some((p) => p.endsWith(":8080")));
  assert.equal(ports.length, 2);
});

test("the certificates and their private key are never committed", () => {
  assert.match(read(".gitignore"), /^deploy\/certs\/$/m);
});

test("the dev certificate script covers localhost and 127.0.0.1 and leaves a key the unprivileged nginx user can read", () => {
  const script = read("deploy", "make-dev-cert.sh");
  assert.match(script, /subjectAltName=DNS:localhost,IP:127\.0\.0\.1/);
  assert.match(script, /^set -eu/m);
  assert.match(script, /chmod 644 "\$dir\/privkey\.pem"/);
  assert.match(script, /DEVELOPMENT ONLY|development only|only for/i);
});

test("the dev certificate script works in Git Bash on Windows, which would otherwise rewrite /CN=localhost into a file path, and stops if openssl fails", () => {
  const script = read("deploy", "make-dev-cert.sh");
  assert.match(script, /^export MSYS_NO_PATHCONV=1$/m);
  assert.match(script, /^set -eu$/m);
  // the key and certificate are only reported as written once openssl has succeeded
  assert.ok(script.indexOf("MSYS_NO_PATHCONV") < script.indexOf("openssl req"));
  assert.ok(script.indexOf("openssl req") < script.indexOf("Wrote"));
});

test("the documentation says TRUST_PROXY must be 2 with the TLS proxy, and why", () => {
  const docs = read("docs", "TLS.md");
  assert.match(docs, /TRUST_PROXY=2/);
  assert.match(docs, /rate limit/i);
  assert.match(docs, /same address|one address|proxy's address/i);
});

// ---------------------------------------------------------------- the handshake probe itself

const { spawnSync } = require("node:child_process");
const probe = read("deploy", "tls-proxy", "tls-probe.sh");
const parser = probe.match(/^negotiated\(\) \{ (.*) \}$/m);
const hasSh = spawnSync("sh", ["-c", "true"]).status === 0;

// Real `openssl s_client` output (OpenSSL 3.0), trimmed: a refused TLS 1.1 handshake, an accepted TLS 1.3 one and an accepted TLS 1.2 one.
const REFUSED = [
  "4097A8834E740000:error:0A00042E:SSL routines:ssl3_read_bytes:tlsv1 alert protocol version:../ssl/record/rec_layer_s3.c:1602:SSL alert number 70",
  "---",
  "no peer certificate available",
  "---",
  "SSL handshake has read 7 bytes and written 104 bytes",
  "New, (NONE), Cipher is (NONE)",
  "SSL-Session:",
  "    Protocol  : TLSv1.1",
  "    Cipher    : 0000",
].join("\n");
const TLS13 = ["SSL handshake has read 1365 bytes and written 305 bytes", "New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384", "Server public key is 2048 bit"].join("\n");
const TLS12 = ["New, TLSv1.2, Cipher is ECDHE-RSA-AES256-GCM-SHA384", "SSL-Session:", "    Protocol  : TLSv1.2"].join("\n");

// An accepted TLS 1.1 handshake: the "New," line carries the CIPHER SUITE's minimum version (TLSv1.0 for AES256-SHA), not the protocol that was negotiated.
const TLS11_OK = ["New, TLSv1.0, Cipher is AES256-SHA", "SSL-Session:", "    Protocol  : TLSv1.1", "    Cipher    : AES256-SHA"].join("\n");

const negotiated = (output) => spawnSync("sh", ["-c", parser[1]], { input: output, encoding: "utf8" }).stdout.trim();

test("the probe decides success from 'New, (NONE)', and reads the protocol from the Protocol line (falling back to the 'New,' label for TLS 1.3, which has no such line)", { skip: !hasSh }, () => {
  assert.ok(parser, "tls-probe.sh has no one-line negotiated() function");
  assert.equal(negotiated(TLS13), "TLSv1.3", "an accepted TLS 1.3 handshake has no Protocol line at all");
  assert.equal(negotiated(TLS12), "TLSv1.2");
  assert.equal(negotiated(TLS11_OK), "TLSv1.1", "the 'New,' line says TLSv1.0 here: that is the cipher suite, not the protocol");
  assert.equal(negotiated(REFUSED), "", "a refused handshake still prints 'Protocol : TLSv1.1' for the version it asked for");
  assert.equal(negotiated(""), "", "no output at all (could not connect) is not a success");
});

test("the probe checks for a refused handshake before it trusts the Protocol line", () => {
  const code = probe.replace(/^#.*$/gm, "");
  assert.ok(code.indexOf("New, (NONE)") !== -1);
  assert.ok(code.indexOf("New, (NONE)") < code.indexOf("Protocol"));
});
