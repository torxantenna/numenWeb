#!/bin/sh
# Checks the proof of concept against Numen's own test (numen/test/test.sh):
# the same recording and phrases must produce the actions "n u m e n", first in
# Node and then in headless Chromium. Run ./build.sh first.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"

phrases="$(node "$HERE/poc/run-node.js" "$DIST" 2>/dev/null)"
expected='nerd
urge
made
eve
nerd'
if [ "$phrases" = "$expected" ]; then
	echo "PASSED TEST (node)"
else
	printf 'FAILED TEST (node), got:\n%s\n' "$phrases"
	exit 1
fi

node "$HERE/poc/test-browser.js" "$DIST"
