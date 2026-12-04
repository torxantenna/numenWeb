#!/bin/sh
# Prepares the model files the browser loads, but for the dictation graph, in
# OUTDIR/web-model, from OUTDIR/model:
#
#   ./build-web-model.sh OUTDIR
#
# - Only the files KAG reads, and the model's LICENSE.txt and AUTHORS.txt. Of
#   the model's text tables, KAG keeps a "base" copy to rebuild the lexicon from
#   when user_lexicon.txt changes; the browser doesn't change it, so those are
#   left out (but words.base.txt, which KAG also reads at start-up).
# - final.mdl without the branch of the network that is only used in
#   training (output-xent): 6.8 MB smaller. Recognition is the same, but for
#   float rounding (see README.md).
# - KAG's cache, filled by starting Caster once (in Node, as in the browser):
#   the compiled grammar rules in cache/, and file_cache.json, which records
#   the model files' hashes. With it, KAG doesn't rebuild the lexicon or
#   recompile the rules when the page starts. Its entries are keyed by file
#   name and content, not by path, and don't depend on the dictation graph.
#
# The page adds the dictation graph the user chooses, from OUTDIR/dictation
# (build-dictation.sh), as Dictation.fst.
#
# Needs OUTDIR/model (fetch-model.sh, build-lexicon.sh), OUTDIR/dictation,
# OUTDIR/python, OUTDIR/wheels and OUTDIR/tools/nnet3-am-copy.js
# (kag-wasm/build.sh).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(cd "$1" && pwd)"
SRC="$OUT/model"
DST="$OUT/web-model"

rm -rf "$DST"
mkdir -p "$DST/conf" "$DST/ivector_extractor"
cd "$SRC"
for f in LICENSE.txt AUTHORS.txt KAG_VERSION tree phones.txt nonterminals.txt disambig.int \
	wdisambig_phones.int wdisambig_words.int left_context_phones.txt \
	words.txt words.base.txt align_lexicon.int lexiconp_disambig.txt \
	L_disambig.fst user_lexicon.txt conf/*.conf ivector_extractor/*; do
	cp "$f" "$DST/$f"
done
# KAG builds its cache from these, then doesn't need them.
for f in align_lexicon.base.int lexiconp_disambig.base.txt; do
	cp "$SRC/$f" "$DST/$f"
done

node "$OUT/tools/nnet3-am-copy.js" --edits='remove-output-nodes name=output-xent; remove-orphans' \
	"$SRC/final.mdl" "$DST/final.mdl" 2>&1 | grep -v '^LOG\|nnet3-am-copy.js' || true

# Start Caster once with the Kaldi engine (and the first dictation graph),
# recognizing nothing.
DICTATION="$(ls "$OUT/dictation" | sed -n 's/^Dictation-pruned-\(.*\)\.fst$/\1/p' | head -n 1)" \
	node "$HERE/test/run.mjs" "$OUT" kaldi 2>/dev/null
if ! [ -s "$DST/file_cache.json" ] || [ -z "$(ls "$DST/cache")" ]; then
	echo "Starting Caster didn't fill KAG's cache in $DST" >&2
	exit 1
fi
rm "$DST/align_lexicon.base.int" "$DST/lexiconp_disambig.base.txt"

du -sh "$DST"
