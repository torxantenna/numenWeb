#!/bin/sh
# Tests the web build of numen (run ./build.sh first):
#
# 1. numen/test's recording and phrases, through --audio, in Node. Same check as
#    numen/test/test.sh.
# 2. test/speech.wav through the microphone path (resampler and
#    /dev/numen/microphone) with the default phrases, in Node.
# 3. The page in headless Chromium, with test/speech.wav as the microphone.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"

check() { # check NAME EXPECTED ACTUAL
	if [ "$3" = "$2" ]; then
		echo "PASSED TEST ($1)"
	else
		printf 'FAILED TEST (%s), got:\n%s\nwant:\n%s\n' "$1" "$3" "$2"
		exit 1
	fi
}

check node "nerd
urge
made
eve
nerd" "$(node "$HERE/test/run-node.js" "$DIST" 2>/dev/null)"

# One line per phrase: the dotool commands it produced.
check microphone "troy:
cap: key ctrl+x:c
nerd: key x:n
urge: key x:u
made: key x:m
each: key x:e
nerd: key x:n
yes: key x:Return" "$(node "$HERE/test/run-mic-node.js" "$DIST" "$HERE/test/speech.wav" 2>/dev/null)"

node "$HERE/test/test-browser.js" "$DIST"
