#!/bin/sh
# Puts the files to upload to the Hugging Face model repository
# kaldi_model_daanzu_20211030-smalllm-caster-web in OUTDIR/hf:
#
#   ./build-hf.sh OUTDIR
#
#   README.md                                 the model card (huggingface/README.md)
#   kaldi_model_daanzu_20211030-smalllm.zip   daanzu's release, unchanged
#   browser/kaldi_model.tar.gz                OUTDIR/web-model, as kaldi_model/
#   browser/Dictation-pruned-THETA.fst.gz     each of OUTDIR/dictation's graphs
#   SHA256SUMS                                the files' checksums
#
# The tar and gzip files are reproducible: the same inputs give the same
# bytes. The model card says which commit of this repository built them.
#
# Needs OUTDIR/web-model (build-web-model.sh), OUTDIR/dictation
# (build-dictation.sh), and the zip in $WORKDIR (fetch-model.sh).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(cd "$1" && pwd)"
WORK="${WORKDIR:-$HERE/work}"
HF="$OUT/hf"
NAME=kaldi_model_daanzu_20211030-smalllm
CHECKSUM=bc7a8268438356da22cc640f8c5b301dedfb1b00b363a8572eebfcfbf227ed3d

rm -rf "$HF"
mkdir -p "$HF/browser"
echo "$CHECKSUM  $WORK/$NAME.zip" | sha256sum -c --quiet
ln "$WORK/$NAME.zip" "$HF/" 2>/dev/null || cp "$WORK/$NAME.zip" "$HF/"

# The model's release date, for every file's modification time.
tar --sort=name --mtime='2021-10-30 00:00:00Z' --owner=0 --group=0 --numeric-owner \
	--format=gnu --transform='s,^web-model,kaldi_model,' -C "$OUT" -cf - web-model |
	gzip -9 -n > "$HF/browser/kaldi_model.tar.gz"
for f in "$OUT"/dictation/Dictation-pruned-*.fst; do
	gzip -9 -n -c "$f" > "$HF/browser/$(basename "$f").gz"
done

COMMIT="$(git -C "$HERE" rev-parse HEAD)"
if [ -n "$(git -C "$HERE" status --porcelain -- .)" ]; then
	echo "warning: $HERE has uncommitted changes; the model card names $COMMIT" >&2
fi
sed "s/@COMMIT@/$COMMIT/g" "$HERE/huggingface/README.md" > "$HF/README.md"

(cd "$HF" && find . -type f ! -name SHA256SUMS ! -name README.md | sed 's,^\./,,' | sort |
	xargs sha256sum > SHA256SUMS)
cat "$HF/SHA256SUMS"
du -ah "$HF" | sort -k2
