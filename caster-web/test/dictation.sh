#!/bin/sh
# Measures dictation accuracy in the WebAssembly build (run ./build.sh first),
# with each of the given dictation graphs:
#
#   test/dictation.sh [GRAPH...]
#
# GRAPH is a THETA from dist/dictation (Dictation-pruned-THETA.fst), or "full"
# for the model's own; by default, each in dist/dictation and then "full". It
# prints the word error rate for each voice and graph, and writes what Caster
# heard to work/dictation-test/VOICE-GRAPH.txt.
#
# The audio is test/dictation-sentences.txt, 50 everyday sentences after
# "say", Caster's command for typing what follows, synthesized with two Piper
# voices: en_US-ryan-low, which KAG's own tests use, and en_US-lessac-medium.
# Piper's random variation is turned off, so the audio is the same on every
# run. The voices are trained on recordings licensed for non-commercial use only, so
# the audio is made here, in work/dictation-test, rather than kept in the
# repository. Synthesized speech is cleaner than a person at a microphone, so
# these error rates are lower than people should expect; what they show is
# how the graphs compare.
set -eu
HERE="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$HERE/dist"
WORK="${WORKDIR:-$HERE/work}/dictation-test"
SENTENCES="$HERE/test/dictation-sentences.txt"
PIPER_TTS_VERSION=1.9.0
VOICES_REV=0e65c26a78e9a841beb05f417d0240aca74d38cb # rhasspy/piper-voices
VOICES="en/en_US/ryan/low/en_US-ryan-low en/en_US/lessac/medium/en_US-lessac-medium"

GRAPHS="$*"
if [ -z "$GRAPHS" ]; then
	GRAPHS="$(ls "$DIST/dictation" | sed -n 's/^Dictation-pruned-\(.*\)\.fst$/\1/p') full"
fi

mkdir -p "$WORK"
[ -x "$WORK/venv/bin/piper" ] || {
	python3 -m venv "$WORK/venv"
	"$WORK/venv/bin/pip" install --quiet "piper-tts==$PIPER_TTS_VERSION"
}
for v in $VOICES; do
	name="$(basename "$v")"
	dir="$WORK/$name"
	if ! [ -e "$dir/.done" ]; then
		mkdir -p "$dir"
		for ext in onnx onnx.json; do
			[ -e "$WORK/$name.$ext" ] || curl --fail --location --silent --show-error \
				-o "$WORK/$name.$ext" "https://huggingface.co/rhasspy/piper-voices/resolve/$VOICES_REV/$v.$ext"
		done
		i=0
		while read -r line; do
			i=$((i + 1))
			# Without Piper's random variation (noise), so the audio, and the
			# results, are the same on every run.
			echo "$line" | "$WORK/venv/bin/piper" -m "$WORK/$name.onnx" --noise-scale 0 --noise-w-scale 0 \
				-f "$dir/raw.wav" >/dev/null 2>&1
			# 16 kHz, with half a second of silence before and after.
			python3 -I - "$dir/raw.wav" "$dir/$(printf %02d $i).wav" <<'PY'
import array, sys, wave
with wave.open(sys.argv[1]) as r:
    rate, data = r.getframerate(), array.array("h", r.readframes(r.getnframes()))
ratio = rate / 16000
out = array.array("h")
for i in range(int(len(data) / ratio)):  # linear interpolation
    x = i * ratio
    k = int(x)
    a, b = data[k], data[min(k + 1, len(data) - 1)]
    out.append(int(a + (b - a) * (x - k)))
silence = array.array("h", [0] * 8000)
with wave.open(sys.argv[2], "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(16000)
    w.writeframes((silence + out + silence).tobytes())
PY
		done < "$SENTENCES"
		rm -f "$dir/raw.wav"
		touch "$dir/.done"
	fi
done

for v in $VOICES; do
	name="$(basename "$v")"
	for graph in $GRAPHS; do
		result="$WORK/$name-$graph.txt"
		DICTATION="$graph" node "$HERE/test/run.mjs" "$DIST" kaldi "$WORK/$name"/[0-9]*.wav 2>/dev/null |
			sed -n 's/^heard: //p' > "$result"
		python3 -I - "$SENTENCES" "$result" "$name" "$graph" <<'PY'
import sys
refs = open(sys.argv[1]).read().splitlines()
hyps = open(sys.argv[2]).read().splitlines()
assert len(refs) == len(hyps), "expected %d results, got %d" % (len(refs), len(hyps))
def distance(a, b):  # word-level Levenshtein distance
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(b) + 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
    return d[len(b)]
errors = sum(distance(r.split(), h.split()) for r, h in zip(refs, hyps))
words = sum(len(r.split()) for r in refs)
print("%-20s %-6s word error rate %4.1f%% (%d errors in %d words)" % (sys.argv[3], sys.argv[4], 100 * errors / words, errors, words))
PY
	done
done
