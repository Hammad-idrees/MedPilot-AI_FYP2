// The TLS override file removes two ways to get the client address wrong (see docs/TLS.md). Run with: node --test deploy/tls-proxy/override.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..", "..");
const overridePath = path.join(root, "docker-compose.tls.yml");
const exists = fs.existsSync(overridePath);
const text = exists ? fs.readFileSync(overridePath, "utf8").replace(/\r\n/g, "\n") : "";

test("docker-compose.tls.yml exists and says how to use it", () => {
  assert.ok(exists, "docker-compose.tls.yml is missing");
  assert.match(text, /docker compose -f docker-compose\.yml -f docker-compose\.tls\.yml --profile tls up/);
});

test("it sets TRUST_PROXY to 2, so the API sees the real client behind two proxies", () => {
  assert.match(text, /TRUST_PROXY:\s*"?2"?/);
});

test("it unpublishes the backend and the frontend, so nobody can reach them directly and forge an address", () => {
  assert.match(text, /backend:[\s\S]*ports:\s*!reset\s*\[\]/);
  assert.match(text, /frontend:[\s\S]*ports:\s*!reset\s*\[\]/);
});

test("it does not touch the TLS proxy, whose ports stay published", () => {
  assert.doesNotMatch(text, /tls-proxy:/);
});

// The merged configuration, as Docker Compose resolves it. Skipped where docker is not installed.
const compose = (args, env = {}) =>
  spawnSync("docker", ["compose", "-f", "docker-compose.yml", "-f", "docker-compose.tls.yml", "--profile", "tls", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, POSTGRES_PASSWORD: "x", JWT_SECRET: "x", SYSTEM_ADMIN_PASSWORD: "x", ENGINE_API_KEY: "x", ...env },
  });
const hasCompose = spawnSync("docker", ["compose", "version"], { encoding: "utf8" }).status === 0;

test("the merged configuration is valid", { skip: !hasCompose }, () => {
  const r = compose(["config", "-q"]);
  assert.equal(r.status, 0, r.stderr);
});

test("merged: the backend and frontend publish nothing, TRUST_PROXY is 2, the TLS proxy still publishes 443 and 80", { skip: !hasCompose }, () => {
  const r = compose(["config", "--format", "json"]);
  assert.equal(r.status, 0, r.stderr);
  const services = JSON.parse(r.stdout).services;
  assert.equal((services.backend.ports ?? []).length, 0, "backend still publishes a port");
  assert.equal((services.frontend.ports ?? []).length, 0, "frontend still publishes a port");
  assert.equal(String(services.backend.environment.TRUST_PROXY), "2");
  const published = (services["tls-proxy"].ports ?? []).map((p) => `${p.published}:${p.target}`).sort();
  assert.deepEqual(published, ["443:8443", "80:8080"]);
});

test("merged: the client URL defaults to https, and a value from the environment still wins", { skip: !hasCompose }, () => {
  const byDefault = JSON.parse(compose(["config", "--format", "json"], { CLIENT_URL: "" }).stdout).services.backend.environment.CLIENT_URL;
  assert.match(byDefault, /^https:\/\//);
  const custom = JSON.parse(compose(["config", "--format", "json"], { CLIENT_URL: "https://clinic.example" }).stdout).services.backend.environment.CLIENT_URL;
  assert.equal(custom, "https://clinic.example");
});

test("merged: the uptime probe and everything else on the internal network are unaffected", { skip: !hasCompose }, () => {
  const r = compose(["--profile", "uptime", "config", "--format", "json"]);
  assert.equal(r.status, 0, r.stderr);
  const probe = JSON.parse(r.stdout).services["uptime-probe"];
  assert.match(probe.environment.PROBE_URLS, /backend=http:\/\/backend:5000\//);
});
