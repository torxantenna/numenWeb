#!/bin/sh
# Tests the Caster proof of concept (run ./build.sh first), in Node:
#
# 1. Caster with Dragonfly's text engine, which parses typed phrases as if they
#    had been spoken.
#    Then the same with the imitations of Chrome and Git Bash, or VS Code, in front, whose
#    commands are only active there, and test/coverage.mjs, which checks what each command
#    does in the imitation applications, and that APPS.md is up to date.
# 2. Caster with Dragonfly's Kaldi engine, recognizing test/wav/*.wav (the same
#    phrases, synthesized with espeak-ng), with each dictation graph in
#    dist/dictation.
# 3. The same recordings played one after another, with silence between, through
#    caster_web.listen(), as the page plays the microphone: Dragonfly's voice
#    activity detection has to find the utterances.
# 4. If dist/site (build-site.sh) and dist/hf (build-hf.sh) have been built: the
#    page, in headless Chromium, with the recordings as its microphone and the
#    smaller dictation graph (test/test-browser.mjs). It also checks that the
#    page takes the model from its cache after a reload. Chromium plays the
#    recordings into a 48 kHz audio context, which the page resamples to
#    16 kHz, and the timing varies, so the audio isn't quite the same as the
#    files: of the borderline two ("arch brov char" and "dot tau com"), each is
#    heard one way or the other from run to run. So this test leaves them out.
#    Then with Git Bash in front, and with VS Code.
#    Needs Playwright with Chromium.
#
# Each checks what Caster heard and the keys it pressed. The Kaldi engine's
# results are those of KAG's native Linux build, on the same recordings in the
# same order (the results depend on what came before; see README.md): it
# hears espeak-ng's "dot tau com" as "dot two tau com".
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

check "no application" "heard: (nothing)
keys: 
heard: sauce
keys: key Up" "$(node "$HERE/test/run.mjs" "$DIST" text "new tab three" "sauce" 2>/dev/null)"

check chrome "heard: new tab three
keys: key ctrl+t | key ctrl+t | key ctrl+t
heard: sauce
keys: key Up" "$(APP=chrome node "$HERE/test/run.mjs" "$DIST" text "new tab three" "sauce" 2>/dev/null)"

check "git bash" "heard: get bug fix commit twelve
keys: type git commit -m \"\" | key Left | type fixes #12  | key BackSpace
heard: (nothing)
keys: " "$(APP=gitbash node "$HERE/test/run.mjs" "$DIST" text "get bug fix commit twelve" "new tab" 2>/dev/null)"

check "vs code" "heard: indent sauce dunce
keys: key ctrl+] | key Up | key Down
heard: line six
keys: key ctrl+g | type 6 | key Return" "$(APP=vscode node "$HERE/test/run.mjs" "$DIST" text "indent sauce dunce" "line six" 2>/dev/null)"

check coverage "" "$(node "$HERE/test/coverage.mjs" "$DIST" --check 2>&1 >/dev/null)"

W="$HERE/test/wav"
KALDI_EXPECTED="heard: numb forty two
keys: type 42
heard: say hello world
keys: type hello world
heard: sauce
keys: key Up
heard: arch brov char
keys: type a | type b | type c
heard: dot two tau com
keys: type . | type . | key Escape | key End | type , | key Return
heard: lease ross
keys: key Left | key Right"
for graph in "$DIST"/dictation/Dictation-pruned-*.fst; do
	theta="${graph##*/Dictation-pruned-}"
	theta="${theta%.fst}"
	check "kaldi, dictation $theta" "$KALDI_EXPECTED" "$(DICTATION="$theta" node "$HERE/test/run.mjs" "$DIST" kaldi \
		"$W/numb-forty-two.wav" "$W/say-hello-world.wav" "$W/sauce.wav" \
		"$W/arch-brov-char.wav" "$W/dot-tau-com.wav" "$W/lease-ross.wav" 2>/dev/null)"
done

check "kaldi, chrome" "heard: numb forty two
keys: type 42
heard: new tab
keys: key ctrl+t
heard: google that
keys: key ctrl+c | key ctrl+t | key ctrl+v | key Return" "$(APP=chrome node "$HERE/test/run.mjs" "$DIST" kaldi \
	"$W/numb-forty-two.wav" "$W/new-tab.wav" "$W/google-that.wav" 2>/dev/null)"

# "get bug fix commit" says another command itself, with Dragonfly's Mimic, which
# used to stop the Kaldi engine at the next phrase (see
# patches/dragonfly-web.patch).
check "kaldi, git bash" "heard: get status
keys: type git status
heard: get bug fix commit twelve
keys: type git commit -m \"\" | key Left | type fixes #12  | key BackSpace
heard: shock
keys: key Return" "$(APP=gitbash node "$HERE/test/run.mjs" "$DIST" kaldi \
	"$W/get-status.wav" "$W/get-bug-fix-commit-twelve.wav" "$W/shock.wav" 2>/dev/null)"

check "kaldi, vs code" "heard: line six
keys: key ctrl+g | type 6 | key Return
heard: comment line
keys: key ctrl+/
heard: indent sauce dunce
keys: key ctrl+] | key Up | key Down
heard: split editor
keys: key ctrl+\\" "$(APP=vscode node "$HERE/test/run.mjs" "$DIST" kaldi \
	"$W/line-six.wav" "$W/comment-line.wav" "$W/indent-sauce-dunce.wav" "$W/split-editor.wav" 2>/dev/null)"

check listen "$KALDI_EXPECTED" "$(node "$HERE/test/run.mjs" "$DIST" listen \
	"$W/numb-forty-two.wav" "$W/say-hello-world.wav" "$W/sauce.wav" \
	"$W/arch-brov-char.wav" "$W/dot-tau-com.wav" "$W/lease-ross.wav" 2>/dev/null)"

if [ -d "$DIST/site" ] && [ -d "$DIST/hf" ]; then
	check browser "heard: numb forty two
keys: type 42
heard: say hello world
keys: type hello world
heard: sauce
keys: key Up
heard: lease ross
keys: key Left | key Right
heard: new tab
keys: key ctrl+t" "$(DICTATION=3e-7 node "$HERE/test/test-browser.mjs" "$DIST/site" "$DIST/hf" \
		"$W/numb-forty-two.wav" "$W/say-hello-world.wav" "$W/sauce.wav" "$W/lease-ross.wav" \
		"$W/new-tab.wav" 2>/dev/null)"

	check "browser, git bash" "heard: get status
keys: type git status
heard: shock
keys: key Return
heard: get bug fix commit twelve
keys: type git commit -m \"\" | key Left | type fixes #12  | key BackSpace
heard: numb forty two
keys: type 42" "$(APP=gitbash DICTATION=3e-7 node "$HERE/test/test-browser.mjs" "$DIST/site" "$DIST/hf" \
		"$W/get-status.wav" "$W/shock.wav" "$W/get-bug-fix-commit-twelve.wav" "$W/numb-forty-two.wav" 2>/dev/null)"

	check "browser, vs code" "heard: line six
keys: key ctrl+g | type 6 | key Return
heard: comment line
keys: key ctrl+/
heard: indent sauce dunce
keys: key ctrl+] | key Up | key Down
heard: split editor
keys: key ctrl+\\" "$(APP=vscode DICTATION=3e-7 node "$HERE/test/test-browser.mjs" "$DIST/site" "$DIST/hf" \
		"$W/line-six.wav" "$W/comment-line.wav" "$W/indent-sauce-dunce.wav" "$W/split-editor.wav" 2>/dev/null)"
fi
