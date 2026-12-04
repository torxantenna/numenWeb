#!/bin/sh
# Downloads kaldi-active-grammar's smallest English model,
# kaldi_model_daanzu_20211030-smalllm, by David Zurow (daanzu), checks it, and
# unpacks it to OUTDIR/model:
#
#   ./fetch-model.sh OUTDIR
#
# The zip (400 MB) is kept in $WORKDIR (default ./work), unchanged, to be
# uploaded to Hugging Face with the files made from it (build-hf.sh), and
# isn't downloaded again while it's there. Unpacked, the model is 1 GB:
# G.fst (152 MB) is the language model that build-dictation.sh makes smaller
# dictation graphs from, and g2p/ has the NLTK data that build-lexicon.sh's
# g2p_en needs. The original dictation graph, Dictation.fst (712 MB), is far
# too big for a web page; see README.md.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$1/model"
WORK="${WORKDIR:-$HERE/work}"
NAME=kaldi_model_daanzu_20211030-smalllm
URL="https://github.com/daanzu/kaldi-active-grammar/releases/download/v3.0.0/$NAME.zip"
CHECKSUM=bc7a8268438356da22cc640f8c5b301dedfb1b00b363a8572eebfcfbf227ed3d
ZIP="$WORK/$NAME.zip"

mkdir -p "$WORK"
if ! echo "$CHECKSUM  $ZIP" | sha256sum -c --quiet >/dev/null 2>&1; then
	curl --fail --location --silent --show-error -o "$ZIP.part" "$URL"
	echo "$CHECKSUM  $ZIP.part" | sha256sum -c --quiet
	mv "$ZIP.part" "$ZIP"
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
unzip -q "$ZIP" -d "$tmp"
rm -rf "$OUT"
mv "$tmp/kaldi_model" "$OUT"
du -sh "$OUT"
