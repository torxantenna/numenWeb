#!/bin/sh
# Builds the Numen web demo into ./dist:
#
#   ./build.sh
#
# It runs vosk-wasm/build.sh if dist/vosk.wasm is missing (slow, but only needed
# once) and fetch-model.sh if dist/model.tar is missing. Set NUMEN_VERSION to
# override the version numen reports (by default, from git describe).
#
# Then serve dist over HTTP, for example with `python3 -m http.server -d dist`,
# and open it in a browser. To host it, see Dockerfile.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
mkdir -p "$DIST"

if ! [ -e "$DIST/vosk.wasm" ]; then
	"$HERE/vosk-wasm/build.sh" "$DIST"
fi

# numen itself, built with the browser version of the Vosk binding (see go.work).
VERSION="${NUMEN_VERSION:-$(git -C "$HERE/.." describe --long --abbrev=12 --tags --dirty 2>/dev/null || echo web)}"
(cd "$HERE/../numen" && GOWORK="$HERE/go.work" GOOS=js GOARCH=wasm \
	go build -trimpath -ldflags "-X 'main.Version=$VERSION'" -o "$DIST/numen.wasm" .)
GOROOT="$(go env GOROOT)"
if [ -e "$GOROOT/lib/wasm/wasm_exec.js" ]; then
	cp "$GOROOT/lib/wasm/wasm_exec.js" "$DIST/"
else # before Go 1.24
	cp "$GOROOT/misc/wasm/wasm_exec.js" "$DIST/"
fi

if ! [ -e "$DIST/model.tar" ]; then
	"$HERE/fetch-model.sh" "$DIST"
fi

# numen's default phrase files, installed at /etc/numen/phrases in the browser.
tar -cf "$DIST/phrases.tar" -C "$HERE/../numen/phrases" $(cd "$HERE/../numen/phrases" && ls ./*.phrases)

cp "$HERE"/app/* "$DIST/"

# The sizes of the files the worker downloads, for its progress bar: when the
# server sends them compressed, Content-Length is the compressed size.
{
	printf '{'
	sep=
	for f in vosk.wasm numen.wasm model.tar phrases.tar; do
		printf '%s"%s": %s' "$sep" "$f" "$(wc -c < "$DIST/$f" | tr -d ' ')"
		sep=', '
	done
	printf '}\n'
} > "$DIST/files.json"
echo "Built $DIST"
