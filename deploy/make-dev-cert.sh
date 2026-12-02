#!/usr/bin/env sh
# DEVELOPMENT ONLY: a self-signed certificate for trying the TLS profile on your own machine. Browsers will warn about it.
# For anything shared, put a real certificate (for example from Let's Encrypt) in deploy/certs instead, with a key only the proxy can read.
# Needs OpenSSL 1.1.1 or newer, or LibreSSL 3.1 or newer (for -addext); the macOS system openssl is older: install OpenSSL (brew install openssl).
set -eu
# Git Bash on Windows rewrites an argument like /CN=localhost into a file path (C:/Program Files/Git/CN=localhost) and openssl then fails.
export MSYS_NO_PATHCONV=1
dir="$(dirname "$0")/certs"
mkdir -p "$dir"
# Never overwrite what is there: it may be a real certificate and key.
if { [ -e "$dir/fullchain.pem" ] || [ -e "$dir/privkey.pem" ]; } && [ "${FORCE:-}" != "1" ]; then
  echo "A certificate or key already exists in $dir. Not overwriting it. Set FORCE=1 to replace it with a new self-signed development certificate." >&2
  exit 1
fi
openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -keyout "$dir/privkey.pem" -out "$dir/fullchain.pem" \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
# openssl writes the key readable by its owner only; the proxy runs as an unprivileged user (uid 101) and could not read it on a Linux host.
# Acceptable for a throwaway development key that never leaves this folder (deploy/certs is git-ignored); not for a real one.
chmod 644 "$dir/privkey.pem"
echo "Wrote $dir/fullchain.pem and $dir/privkey.pem"
