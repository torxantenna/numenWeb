#!/bin/sh
# Tests the Caster proof of concept (run ./build.sh first), in Node:
#
# 1. Caster with Dragonfly's text engine, which parses typed phrases as if they
#    had been spoken.
# 2. Caster with Dragonfly's Kaldi engine, recognizing test/wav/*.wav (the same
#    phrases, synthesized with espeak-ng).
#
# Each checks what Caster heard and the keys it pressed. "brov" isn't in the
# model's lexicon (see README.md), so the Kaldi engine hears "ross" instead.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
[ -d "$HERE/node_modules/pyodide" ] || (cd "$HERE" && npm install --silent)

check() { # check NAME EXPECTED ACTUAL
	if [ "$3" = "$2" ]; then
		echo "PASSED TEST ($1)"
	else
		printf 'FAILED TEST (%s), got:\n%s\nwant:\n%s\n' "$1" "$3" "$2"
		exit 1
	fi
}

check text "heard: numb forty two
keys: type 42
heard: say hello world
keys: type hello world
heard: sauce
keys: key Up
heard: arch brov char
keys: type a | type b | type c
heard: dot tau com
keys: type . | key Escape | key End | type , | key Return
heard: lease ross
keys: key Left | key Right" "$(node "$HERE/test/run.mjs" "$DIST" text \
	"numb forty two" "say hello world" "sauce" "arch brov char" "dot tau com" "lease ross" 2>/dev/null)"

W="$HERE/test/wav"
check kaldi "heard: numb forty two
keys: type 42
heard: say hello world
keys: type hello world
heard: sauce
keys: key Up
heard: arch ross char
keys: type a | key Right | type c
heard: dot tau com
keys: type . | key Escape | key End | type , | key Return
heard: lease ross
keys: key Left | key Right" "$(node "$HERE/test/run.mjs" "$DIST" kaldi \
	"$W/numb-forty-two.wav" "$W/say-hello-world.wav" "$W/sauce.wav" \
	"$W/arch-brov-char.wav" "$W/dot-tau-com.wav" "$W/lease-ross.wav" 2>/dev/null)"
