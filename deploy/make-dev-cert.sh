#!/usr/bin/env sh
# Self-signed certificate for trying the TLS profile on your own machine. Browsers will warn about it.
# For anything shared, put a real certificate (for example from Let's Encrypt) in deploy/certs instead.
set -eu
dir="$(dirname "$0")/certs"
mkdir -p "$dir"
openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -keyout "$dir/privkey.pem" -out "$dir/fullchain.pem" \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
echo "Wrote $dir/fullchain.pem and $dir/privkey.pem"
