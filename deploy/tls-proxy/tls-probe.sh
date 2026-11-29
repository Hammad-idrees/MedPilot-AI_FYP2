#!/bin/sh
# Runs INSIDE a container on the compose network (started by verify-tls.sh). Prints one KEY=value per line: the protocol each handshake negotiated, or an empty
# value when the server refused it.
#
# Every "refused" result has a CONTROL: a throwaway server, with a key made here (so nothing depends on being able to read the real private key), that DOES allow
# TLS 1.1, TLS 1.0 or a CBC suite, and a connection to it with the same client. If the control does not connect, the client could not have connected to the proxy
# either, and a "refused" from the proxy would mean nothing. verify-tls.sh checks the controls first.
#
# Reading `openssl s_client` output correctly needs care (tls.test.js checks this parsing against real output):
#  - a refused handshake prints "New, (NONE), Cipher is (NONE)" and STILL prints "Protocol : TLSv1.1" for the version it asked for, so a refusal is detected
#    from the "New, (NONE)" line first;
#  - for an accepted handshake the "Protocol :" line is the negotiated protocol. The "New," line is not: it names the cipher suite's minimum version
#    (TLSv1.0 for AES256-SHA, even over TLS 1.1);
#  - an accepted TLS 1.3 handshake prints no "Protocol :" line, so its "New, TLSv1.3" label is used then (a TLS 1.3 suite only exists in TLS 1.3).
HOSTPORT="${1:-tls-proxy:8443}"

negotiated() { out=$(cat); case "$out" in *"New, (NONE)"*) ;; *) p=$(printf '%s\n' "$out" | sed -n 's/^ *Protocol *: *//p' | head -1); [ -n "$p" ] || p=$(printf '%s\n' "$out" | sed -n 's/^New, \([^,]*\), Cipher is .*/\1/p' | head -1); echo "$p";; esac; }

# negotiated protocol of a handshake: proto <openssl option> <host:port> [cipher list]. A handshake that never completes is cut off after 10 seconds.
proto() {
  if [ -n "${3:-}" ]; then
    echo | timeout 10 openssl s_client -connect "$2" "$1" -cipher "$3" 2>&1 | negotiated
  else
    echo | timeout 10 openssl s_client -connect "$2" "$1" 2>&1 | negotiated
  fi
}

# a throwaway key and certificate, only for the control servers
openssl req -x509 -nodes -newkey rsa:2048 -days 1 -keyout /tmp/control-key.pem -out /tmp/control-cert.pem -subj "/CN=control" >/dev/null 2>&1
control_server() { openssl s_server -quiet -accept "$1" -cert /tmp/control-cert.pem -key /tmp/control-key.pem "$2" -cipher "$3" >/dev/null 2>&1 & }
control_server 4443 -tls1_1 'DEFAULT:@SECLEVEL=0'
PID1=$!
control_server 4444 -tls1 'DEFAULT:@SECLEVEL=0'
PID2=$!
control_server 4445 -tls1_2 'AES256-SHA:@SECLEVEL=0'
PID3=$!
sleep 1

echo "TLS13=$(proto -tls1_3 "$HOSTPORT")"
echo "TLS12=$(proto -tls1_2 "$HOSTPORT")"
echo "TLS11=$(proto -tls1_1 "$HOSTPORT" 'DEFAULT:@SECLEVEL=0')"
echo "TLS10=$(proto -tls1 "$HOSTPORT" 'DEFAULT:@SECLEVEL=0')"
echo "GCM=$(proto -tls1_2 "$HOSTPORT" 'ECDHE-RSA-AES256-GCM-SHA384')"
echo "CBC=$(proto -tls1_2 "$HOSTPORT" 'AES256-SHA:ECDHE-RSA-AES256-SHA:@SECLEVEL=0')"
echo "CONTROL11=$(proto -tls1_1 127.0.0.1:4443 'DEFAULT:@SECLEVEL=0')"
echo "CONTROL10=$(proto -tls1 127.0.0.1:4444 'DEFAULT:@SECLEVEL=0')"
echo "CONTROLCBC=$(proto -tls1_2 127.0.0.1:4445 'AES256-SHA:ECDHE-RSA-AES256-SHA:@SECLEVEL=0')"

kill "$PID1" "$PID2" "$PID3" 2>/dev/null
