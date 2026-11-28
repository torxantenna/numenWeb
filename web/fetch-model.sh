#!/bin/sh
# Downloads the model numen uses by default (see numen/get-model.sh), checks
# it, and writes it to OUTDIR/model.tar as an uncompressed tar that
# app/numen-web.js unpacks into the Emscripten filesystem:
#
#   ./fetch-model.sh OUTDIR
set -eu

OUT="$1"
MODEL=vosk-model-small-en-us-0.15
CHECKSUM=30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498

mkdir -p "$OUT"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl --fail --location --silent --show-error -o "$tmp/$MODEL.zip" \
	"https://alphacephei.com/vosk/models/$MODEL.zip"
echo "$CHECKSUM  $tmp/$MODEL.zip" | sha256sum -c --quiet
unzip -q "$tmp/$MODEL.zip" -d "$tmp"
tar -cf "$OUT/model.tar" -C "$tmp/$MODEL" .
