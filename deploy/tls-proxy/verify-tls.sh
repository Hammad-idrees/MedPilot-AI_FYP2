#!/usr/bin/env bash
# Checks the RUNNING `tls` profile against real behaviour. Needs docker, curl and the stack up:
#
#   sh deploy/make-dev-cert.sh
#   docker compose -f docker-compose.yml -f docker-compose.tls.yml --profile tls up -d --build
#   bash deploy/tls-proxy/verify-tls.sh [compose-project-name]      (default: medpilot)
#
# Exit code 0 when every check passes. Run from the repository root. Self-signed certificate: curl is told not to verify it (-k); the certificate itself
# is not what is being tested here.
#
# A check must not be able to pass because it saw nothing: each one that looks at a response fails when the response is empty (server down), and each
# "refused" result is paired with a control showing the test client could have connected. verify-tls tests (fixes.test.js) exercise the functions below.
set -u
PROJECT="${1:-medpilot}"
HOST="${TLS_HOST:-localhost}"
HTTPS="https://${HOST}"
HTTP="http://${HOST}"
NET="${PROJECT}_default"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROBE="$(cd "$HERE" && (pwd -W 2>/dev/null || pwd))/tls-probe.sh"
SPOOF="6.6.6.6"

pass=0
fail=0
check() { # name, expected-success command
  if eval "$2" >/dev/null 2>&1; then
    echo "PASS  $1"
    pass=$((pass + 1))
  else
    echo "FAIL  $1"
    fail=$((fail + 1))
  fi
}
header() { curl -sk -m 10 -D - -o /dev/null "$@" | tr -d '\r'; }

# HSTS with max-age of at least a year on the response for path $1. Fails when the response is empty or has no such header.
hsts_ok() {
  local h n
  h="$(header "$HTTPS$1" | grep -i '^strict-transport-security: max-age=' | head -1)"
  [ -n "$h" ] || return 1
  n="${h##*[Mm]ax-[Aa]ge=}"
  n="${n%%[!0-9]*}"
  [ -n "$n" ] && [ "$n" -ge 31536000 ]
}
# exactly one HSTS header (the API's own is hidden by the proxy)
hsts_single() { [ "$(header "$HTTPS$1" | grep -ic '^strict-transport-security:')" = "1" ]; }
# the Server header carries no version number. Fails when nothing was received at all.
server_header_ok() {
  local r
  r="$(header "$HTTPS/")"
  echo "$r" | head -1 | grep -q '^HTTP/' || return 1
  ! echo "$r" | grep -i '^server:' | grep -q '[0-9]'
}

# loaded by the tests for the functions above, without running any check
if [ "${VERIFY_TLS_SOURCE_ONLY:-}" = "1" ]; then return 0 2>/dev/null || exit 0; fi

if ! docker inspect "${PROJECT}-tls-proxy-1" >/dev/null 2>&1; then
  echo "FAIL  no container ${PROJECT}-tls-proxy-1: is the stack up, and is the project name right? (bash deploy/tls-proxy/verify-tls.sh <project>)"
  exit 1
fi

echo "== the application over HTTPS"
check "HTTPS serves the page (200)" '[ "$(curl -sk -m 10 -o /dev/null -w "%{http_code}" "$HTTPS/")" = "200" ]'
check "the API answers through TLS (ready)" '[ "$(curl -sk -m 10 -o /dev/null -w "%{http_code}" "$HTTPS/api/health/ready")" = "200" ]'
check "the proxy answers its own health path (does not depend on the frontend)" '[ "$(curl -sk -m 10 -o /dev/null -w "%{http_code}" "$HTTPS/healthz")" = "200" ]'

echo "== plain HTTP only redirects"
check "HTTP answers 301 to the same address over HTTPS" '[ "$(curl -s -m 10 -o /dev/null -w "%{http_code} %{redirect_url}" "$HTTP/")" = "301 ${HTTPS}/" ]'
check "the redirect keeps the path and the query string" '[ "$(curl -s -m 10 -o /dev/null -w "%{redirect_url}" "$HTTP/api/health?x=1")" = "${HTTPS}/api/health?x=1" ]'
check "HTTP serves no content of its own (an API path is redirected, not answered)" '[ "$(curl -s -m 10 -o /dev/null -w "%{http_code}" "$HTTP/api/health/ready")" = "301" ]'

echo "== headers"
for path in "/" "/api/health" "/api/no-such-route" "/assets/missing.js" "/healthz"; do
  check "HSTS on $path (max-age at least a year)" "hsts_ok '$path'"
done
check "exactly one HSTS header on an API response (not the proxy's and the API's)" "hsts_single /api/health/ready"
check "the Server header does not reveal a version" server_header_ok
check "the application's own security headers still pass through (CSP, nosniff)" 'header "$HTTPS/" | grep -qi "^content-security-policy:" && header "$HTTPS/" | grep -qi "^x-content-type-options: nosniff"'

echo "== protocol versions and ciphers (openssl inside the compose network)"
IMAGE="$(docker inspect -f '{{.Config.Image}}' "${PROJECT}-backend-1" 2>/dev/null)"
if [ -z "$IMAGE" ]; then
  echo "FAIL  cannot run the protocol checks: no ${PROJECT}-backend-1 container to take an image with the openssl tool from"
  fail=$((fail + 1))
else
  OUT="$(MSYS_NO_PATHCONV=1 docker run --rm --network "$NET" -v "$PROBE:/probe.sh:ro" "$IMAGE" sh /probe.sh tls-proxy:8443 2>&1)"
  get() { echo "$OUT" | sed -n "s/^$1=//p"; }
  # The controls first: a client that can speak TLS 1.1, TLS 1.0 and a CBC suite to a server that allows them. Without these a refusal below means nothing.
  check "control: this client does speak TLS 1.1 to a server that allows it" '[ "$(get CONTROL11)" = "TLSv1.1" ]'
  check "control: this client does speak TLS 1.0 to a server that allows it" '[ "$(get CONTROL10)" = "TLSv1" ]'
  check "control: this client does use a CBC suite with a server that allows it" '[ "$(get CONTROLCBC)" = "TLSv1.2" ]'
  check "TLS 1.3 is accepted" '[ "$(get TLS13)" = "TLSv1.3" ]'
  check "TLS 1.2 is accepted with an AES-GCM suite" '[ "$(get TLS12)" = "TLSv1.2" ] && [ "$(get GCM)" = "TLSv1.2" ]'
  check "TLS 1.1 is refused" '[ -z "$(get TLS11)" ]'
  check "TLS 1.0 is refused" '[ -z "$(get TLS10)" ]'
  check "CBC cipher suites are refused" '[ -z "$(get CBC)" ]'
  echo "$OUT" | sed 's/^/        /'
fi

echo "== ports"
check "the TLS proxy publishes 443 and 80" 'docker port "${PROJECT}-tls-proxy-1" | grep -q "8443/tcp" && docker port "${PROJECT}-tls-proxy-1" | grep -q "8080/tcp"'
check "the backend port is never published on all interfaces" '! docker port "${PROJECT}-backend-1" 5000/tcp 2>/dev/null | grep -q "0.0.0.0"'
# With TRUST_PROXY=2, whoever can reach one of these ports directly can forge the client address: a failure then. With 1 it is only said out loud.
# docker-compose.tls.yml removes these ports (it needs Docker Compose 2.24 or newer; an older one may ignore the removal, which this check catches).
TRUST="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "${PROJECT}-backend-1" 2>/dev/null | sed -n 's/^TRUST_PROXY=//p' | head -1)"
for pair in "frontend:8080" "backend:5000"; do
  name="${pair%%:*}"
  port="${pair##*:}"
  published="$(docker port "${PROJECT}-${name}-1" "${port}/tcp" 2>/dev/null | head -1)"
  if [ -z "$published" ]; then
    echo "PASS  the ${name} is not published: the only way in is through the TLS proxy"
    pass=$((pass + 1))
  elif [ "${TRUST:-1}" -ge 2 ] 2>/dev/null; then
    echo "FAIL  the ${name} port is published (${published}) and TRUST_PROXY=${TRUST}: a client that reaches it directly can forge its address. Use docker-compose.tls.yml (Compose 2.24 or newer)."
    fail=$((fail + 1))
  else
    echo "WARN  the ${name} port is published (${published}). Reachable only from this machine, but see docs/TLS.md before setting TRUST_PROXY=2."
  fi
done

echo "== the client address the API records (needs TRUST_PROXY=2)"
db() { docker exec "${PROJECT}-db-1" psql -U postgres -d medpilot -tA -c "$1" 2>/dev/null | tr -d '[:space:]'; }
PROXY_IP="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "${PROJECT}-tls-proxy-1" 2>/dev/null)"
BEFORE="$(db "select coalesce(max(id),0) from \"AuditLog\" where route='/api/auth/login'")"
curl -sk -m 10 -o /dev/null -X POST "$HTTPS/api/auth/login" -H "Content-Type: application/json" -H "X-Forwarded-For: $SPOOF" -d '{"email":"nobody@example.invalid","password":"not-a-real-password"}'
sleep 2
ROW="$(db "select ip from \"AuditLog\" where route='/api/auth/login' and id > ${BEFORE:-0} order by id desc limit 1")"
PROXY_SAW="$(docker logs "${PROJECT}-tls-proxy-1" --tail 100 2>&1 | grep 'POST /api/auth/login' | tail -1 | awk '{print $1}')"
echo "        recorded by the API: ${ROW:-nothing}   seen by the TLS proxy: ${PROXY_SAW:-nothing}   (the proxy container itself: ${PROXY_IP:-unknown}; forged: $SPOOF)"
check "this run's login wrote a new audit row (a row from an earlier run is not used; the sign-in limiter has not refused it)" '[ -n "$ROW" ]'
check "a forged X-Forwarded-For sent over HTTPS is not recorded as the client address" '[ -n "$ROW" ] && [ "$ROW" != "$SPOOF" ]'
check "the recorded address is not the TLS proxy's own (all users would share one address)" '[ -n "$ROW" ] && [ "$ROW" != "$PROXY_IP" ]'
check "the recorded address is the one the TLS proxy saw the connection come from" '[ -n "$ROW" ] && [ "$ROW" = "$PROXY_SAW" ]'

echo
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
