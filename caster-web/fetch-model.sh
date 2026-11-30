#!/bin/sh
# Downloads kaldi-active-grammar's smallest English model, checks it, and puts
# it in OUTDIR/model:
#
#   ./fetch-model.sh OUTDIR
#
# The download is 400 MB and the model 1 GB unzipped. Of that, G.fst (152 MB,
# the language model the dictation graph was built from) and g2p/ (data for
# generating pronunciations with g2p_en, which isn't available here) aren't
# used, so they're left out. Dictation.fst (712 MB) is still far too big for a
# web page; see README.md.
set -eu

OUT="$1/model"
NAME=kaldi_model_daanzu_20211030-smalllm
URL="https://github.com/daanzu/kaldi-active-grammar/releases/download/v3.0.0/$NAME.zip"
CHECKSUM=bc7a8268438356da22cc640f8c5b301dedfb1b00b363a8572eebfcfbf227ed3d

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl --fail --location --silent --show-error -o "$tmp/model.zip" "$URL"
echo "$CHECKSUM  $tmp/model.zip" | sha256sum -c --quiet
unzip -q "$tmp/model.zip" -d "$tmp" -x 'kaldi_model/G.fst' 'kaldi_model/g2p/*'
rm -rf "$OUT"
mv "$tmp/kaldi_model" "$OUT"
du -sh "$OUT"
