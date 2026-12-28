#!/bin/sh
# Regenerates test/wav/*.wav: each phrase synthesized with espeak-ng (at
# 22.05 kHz), resampled to 16 kHz 16-bit mono, with half a second of silence
# before and after.
#
#   test/make-wavs.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

for phrase in "numb forty two" "say hello world" "sauce" "arch brov char" "dot tau com" "lease ross" \
	"new tab" "google that" "get status" "shock" "get bug fix commit twelve" \
	"line six" "comment line" "indent sauce dunce" "split editor"; do
	espeak-ng -s 140 -w "$tmp/raw.wav" "$phrase"
	python3 - "$tmp/raw.wav" "$HERE/wav/$(echo "$phrase" | tr ' ' -).wav" <<'EOF'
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
EOF
done
