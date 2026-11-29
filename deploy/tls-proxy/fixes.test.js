// Fixes from the independent review of the TLS work. Run with: node --test deploy/tls-proxy/fixes.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..", "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8").replace(/\r\n/g, "\n");
const have = (cmd, args = ["--version"]) => spawnSync(cmd, args, { encoding: "utf8" }).status === 0;
const hasBash = have("bash");
const hasOpenssl = have("openssl", ["version"]);
const posix = (p) => p.replace(/\\/g, "/");

const conf = read("deploy", "tls-proxy", "nginx.conf");
const verify = read("deploy", "tls-proxy", "verify-tls.sh");
const probe = read("deploy", "tls-proxy", "tls-probe.sh");
const compose = read("docker-compose.yml");

// ---------------------------------------------------------------- nginx and compose

test("HSTS is sent once: the proxy's header replaces the backend's (helmet sends its own)", () => {
  assert.match(conf, /proxy_hide_header\s+Strict-Transport-Security;/);
});

test("the proxy answers a health path itself, so its healthcheck does not depend on the frontend being up", () => {
  assert.match(conf, /location = \/healthz \{[^}]*return 200[^}]*\}/);
  const block = compose.slice(compose.indexOf("\n  tls-proxy:"), compose.indexOf("\n  # Uptime measurement"));
  assert.match(block, /https:\/\/127\.0\.0\.1:8443\/healthz/);
});

// ---------------------------------------------------------------- certificate tooling

const spkiScript = path.join(__dirname, "cert-spki.js");

test("cert-spki.js prints the public-key hash that Chromium's --ignore-certificate-errors-spki-list expects, the same on every platform", { skip: !hasOpenssl }, () => {
  assert.ok(fs.existsSync(spkiScript), "deploy/tls-proxy/cert-spki.js is missing");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spki-"));
  const key = path.join(dir, "k.pem");
  const crt = path.join(dir, "c.pem");
  const made = spawnSync("openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1", "-keyout", key, "-out", crt, "-subj", "//CN=spki-test"], {
    encoding: "utf8",
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  });
  assert.equal(made.status, 0, made.stderr);
  const pub = spawnSync("openssl", ["x509", "-in", crt, "-pubkey", "-noout"], { encoding: "utf8" }).stdout;
  const der = spawnSync("openssl", ["pkey", "-pubin", "-outform", "der"], { input: pub });
  const sha = spawnSync("openssl", ["dgst", "-sha256", "-binary"], { input: der.stdout });
  const expected = sha.stdout.toString("base64");
  const printed = spawnSync(process.execPath, [spkiScript, crt], { encoding: "utf8" });
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout.trim(), expected);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("cert-spki.js fails clearly when there is no certificate", () => {
  assert.ok(fs.existsSync(spkiScript), "deploy/tls-proxy/cert-spki.js is missing");
  const r = spawnSync(process.execPath, [spkiScript, path.join(os.tmpdir(), "no-such-cert.pem")], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /certificate/i);
});

test("make-dev-cert.sh refuses to overwrite a certificate or key that is already there, unless FORCE=1", { skip: !hasOpenssl || !have("sh", ["-c", "true"]) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devcert-"));
  fs.mkdirSync(path.join(dir, "certs"));
  fs.copyFileSync(path.join(root, "deploy", "make-dev-cert.sh"), path.join(dir, "make-dev-cert.sh"));
  fs.writeFileSync(path.join(dir, "certs", "fullchain.pem"), "A REAL CERTIFICATE");
  fs.writeFileSync(path.join(dir, "certs", "privkey.pem"), "A REAL KEY");
  const run = (env = {}) => spawnSync("sh", [posix(path.join(dir, "make-dev-cert.sh"))], { encoding: "utf8", env: { ...process.env, ...env } });

  const refused = run();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr + refused.stdout, /already exist|FORCE=1/);
  assert.equal(fs.readFileSync(path.join(dir, "certs", "fullchain.pem"), "utf8"), "A REAL CERTIFICATE");
  assert.equal(fs.readFileSync(path.join(dir, "certs", "privkey.pem"), "utf8"), "A REAL KEY");

  const forced = run({ FORCE: "1" });
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(fs.readFileSync(path.join(dir, "certs", "fullchain.pem"), "utf8"), /BEGIN CERTIFICATE/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- verify-tls.sh cannot pass when it has seen nothing

// Source the script's functions only, replace `header` with a fake that prints $FAKE, and call one check.
const callCheck = (call, fake) =>
  spawnSync("bash", ["-c", `VERIFY_TLS_SOURCE_ONLY=1 . "${posix(path.join(__dirname, "verify-tls.sh"))}"; header() { printf '%s' "$FAKE"; }; ${call}`], {
    encoding: "utf8",
    env: { ...process.env, FAKE: fake },
  });
const OK_RESPONSE = "HTTP/2 200\nserver: nginx\nstrict-transport-security: max-age=31536000; includeSubDomains\n";

test("the HSTS check FAILS when the header is missing, the response is empty, or max-age is too short", { skip: !hasBash }, () => {
  assert.equal(callCheck("hsts_ok /x", OK_RESPONSE).status, 0, "a good response must pass");
  assert.notEqual(callCheck("hsts_ok /x", "").status, 0, "an empty response (server down) passed");
  assert.notEqual(callCheck("hsts_ok /x", "HTTP/2 502\nserver: nginx\n").status, 0, "a response without HSTS passed");
  assert.notEqual(callCheck("hsts_ok /x", "HTTP/2 200\nstrict-transport-security: max-age=10\n").status, 0, "a 10-second max-age passed");
  assert.notEqual(callCheck("hsts_ok /x", "HTTP/2 200\nstrict-transport-security: includeSubDomains\n").status, 0, "a header with no max-age passed");
});

test("exactly one HSTS header is required", { skip: !hasBash }, () => {
  assert.equal(callCheck("hsts_single /x", OK_RESPONSE).status, 0);
  assert.notEqual(callCheck("hsts_single /x", OK_RESPONSE + "strict-transport-security: max-age=15552000; includeSubDomains\n").status, 0);
  assert.notEqual(callCheck("hsts_single /x", "").status, 0);
});

test("the version-disclosure check FAILS when nothing was received, and when the Server header carries a number", { skip: !hasBash }, () => {
  assert.equal(callCheck("server_header_ok", OK_RESPONSE).status, 0);
  assert.equal(callCheck("server_header_ok", "HTTP/2 200\n").status, 0, "no Server header at all reveals nothing");
  assert.notEqual(callCheck("server_header_ok", "").status, 0, "an empty response (server down) passed");
  assert.notEqual(callCheck("server_header_ok", "HTTP/2 200\nserver: nginx/1.27.2\n").status, 0);
});

test("the script's functions can be loaded without running any check", { skip: !hasBash }, () => {
  const r = callCheck("echo loaded", OK_RESPONSE);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^loaded$/m);
  assert.doesNotMatch(r.stdout, /PASS|FAIL/);
});

test("the script checks that the TLS proxy container exists before it trusts any 'not found' result", () => {
  assert.match(verify, /if ! docker inspect[^\n]*tls-proxy-1/);
});

// ---------------------------------------------------------------- the handshake checks have controls

test("every 'refused' result has a control showing the client could have connected: TLS 1.1, TLS 1.0 and a CBC suite", () => {
  for (const control of ["CONTROL11", "CONTROL10", "CONTROLCBC"]) {
    assert.match(probe, new RegExp(`echo "${control}=`), `${control} is not produced`);
    assert.match(verify, new RegExp(control), `${control} is not checked`);
  }
});

test("the control servers use a throwaway key made in the container, not the real private key, so a production-mode key does not stop the checks", () => {
  assert.doesNotMatch(probe.replace(/^#.*$/gm, ""), /\/certs\/privkey\.pem/);
  assert.match(probe, /openssl req -x509/);
  assert.doesNotMatch(verify.replace(/^#.*$/gm, ""), /-v "\$CERTS:\/certs/);
});

test("a handshake that never completes cannot hang the script: every s_client has a timeout", () => {
  const calls = probe.split("\n").filter((l) => /openssl s_client/.test(l) && !/^\s*#/.test(l));
  assert.ok(calls.length >= 2);
  for (const l of calls) assert.match(l, /timeout \d+ openssl s_client/, l);
});

test("published frontend or backend ports are a failure when TRUST_PROXY is 2, not just a warning", () => {
  assert.match(verify, /TRUST_PROXY/);
  assert.match(verify, /FAIL +the \$\{name\} port is published/);
});

test("the audit-address check uses a row written by its own request, and compares it with the address the proxy logged", () => {
  assert.match(verify, /max\(id\)/i);
  assert.match(verify, /id > /);
  assert.match(verify, /docker logs[^\n]*tls-proxy-1/);
});

// ---------------------------------------------------------------- documentation

const tlsDoc = read("docs", "TLS.md");

test("the key-hash command in the TLS guide is the Node script, not a binary pipe through PowerShell 5.1, which corrupts the bytes", () => {
  assert.match(tlsDoc, /node deploy\/tls-proxy\/cert-spki\.js/);
  assert.doesNotMatch(tlsDoc, /openssl pkey -pubin -outform der \| openssl dgst/);
});

test("the guides name the minimum Docker Compose version for the override file, and what happens on an older one", () => {
  assert.match(tlsDoc, /2\.24/);
  assert.match(read("docker-compose.tls.yml"), /2\.24/);
  assert.match(tlsDoc, /verify-tls\.sh/);
});

test("the guide does not call the address recorded on Docker Desktop 'the real client': there it is the bridge gateway", () => {
  assert.match(tlsDoc, /Docker Desktop/);
  assert.match(tlsDoc, /gateway/);
});

test("the guide warns that HSTS with includeSubDomains sticks to localhost in a browser that trusts the certificate", () => {
  assert.match(tlsDoc, /localhost/);
  assert.match(tlsDoc, /includeSubDomains[\s\S]{0,400}localhost|localhost[\s\S]{0,400}includeSubDomains/);
});

test("no instruction still starts the TLS profile without the override file", () => {
  for (const [file, text] of [
    ["README.md", read("README.md")],
    ["docs/HANDOVER.md", read("docs", "HANDOVER.md")],
    ["deploy/tls-proxy/verify-tls.sh", verify],
  ]) {
    const lines = text.split("\n").filter((l) => /--profile tls up/.test(l));
    for (const l of lines) assert.match(l, /docker-compose\.tls\.yml/, `${file}: ${l.trim()}`);
  }
});

test("the uptime guide no longer says the TLS proxy looks the frontend up once at start-up", () => {
  assert.doesNotMatch(read("docs", "UPTIME.md"), /still looks the frontend up once/);
});

test("the e2e spec's comment says what page.request really uses", () => {
  const spec = read("e2e", "tests", "tls.spec.js");
  assert.doesNotMatch(spec, /goes through the browser's network stack/);
  assert.match(spec, /NODE_EXTRA_CA_CERTS/);
});
