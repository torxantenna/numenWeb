#!/bin/sh
# Builds the Numen web demo into ./dist:
#
#   ./build.sh
#
# Run vosk-wasm/build.sh first (it is slow, but only needed once); this script
# runs it for you if dist/vosk.wasm is missing. Then serve dist over HTTP, for
# example with `python3 -m http.server -d dist`, and open it in a browser.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
mkdir -p "$DIST"

if ! [ -e "$DIST/vosk.wasm" ]; then
	"$HERE/vosk-wasm/build.sh" "$DIST"
fi

# numen itself, built with the browser version of the Vosk binding (see go.work).
VERSION="$(git -C "$HERE/.." describe --long --abbrev=12 --tags --dirty 2>/dev/null || echo web)"
(cd "$HERE/../numen" && GOWORK="$HERE/go.work" GOOS=js GOARCH=wasm \
	go build -trimpath -ldflags "-X 'main.Version=$VERSION'" -o "$DIST/numen.wasm" .)
GOROOT="$(go env GOROOT)"
if [ -e "$GOROOT/lib/wasm/wasm_exec.js" ]; then
	cp "$GOROOT/lib/wasm/wasm_exec.js" "$DIST/"
else # before Go 1.24
	cp "$GOROOT/misc/wasm/wasm_exec.js" "$DIST/"
fi

# The model numen uses by default (see numen/get-model.sh), as an uncompressed
# tar that numen-web.js unpacks into the Emscripten filesystem.
MODEL=vosk-model-small-en-us-0.15
CHECKSUM=30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498
if ! [ -e "$DIST/model.tar" ]; then
	tmp="$(mktemp -d)"
	trap 'rm -rf "$tmp"' EXIT
	curl --fail --location --silent --show-error -o "$tmp/$MODEL.zip" \
		"https://alphacephei.com/vosk/models/$MODEL.zip"
	echo "$CHECKSUM  $tmp/$MODEL.zip" | sha256sum -c --quiet
	unzip -q "$tmp/$MODEL.zip" -d "$tmp"
	tar -cf "$DIST/model.tar" -C "$tmp/$MODEL" .
fi

# numen's default phrase files, installed at /etc/numen/phrases in the browser.
tar -cf "$DIST/phrases.tar" -C "$HERE/../numen/phrases" $(cd "$HERE/../numen/phrases" && ls ./*.phrases)

cp "$HERE"/app/* "$DIST/"
echo "Built $DIST"
