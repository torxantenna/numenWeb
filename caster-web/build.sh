#!/bin/sh
# Builds everything the Caster proof of concept runs into ./dist:
#
#   dist/libkaldi-dragonfly.so  KAG's native library, as a Pyodide side module
#   dist/wheels/                Python packages Pyodide doesn't include
#   dist/python/                Caster, Dragonfly and KAG (patched)
#   dist/model/                 the Kaldi model, with pronunciations for
#                               Caster's words that it lacks (build-lexicon.sh)
#   dist/web-model/             the files of it the page loads, prepared for
#                               the browser (build-web-model.sh)
#   dist/tools/                 Kaldi's nnet3-am-copy, for Node
#
#   ./build.sh
#
# kag-wasm/build.sh is slow (most of an hour on four cores) but runs only if
# dist/libkaldi-dragonfly.so is missing, as fetch-model.sh runs only if
# dist/model is missing and build-wheels.sh if dist/wheels is.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
mkdir -p "$DIST"

[ -e "$DIST/libkaldi-dragonfly.so" ] && [ -e "$DIST/tools/nnet3-am-copy.js" ] ||
	"$HERE/kag-wasm/build.sh" "$DIST"
[ -d "$DIST/wheels" ] || "$HERE/build-wheels.sh" "$DIST"
[ -d "$DIST/model" ] || "$HERE/fetch-model.sh" "$DIST"

"$HERE/sources.sh" "$DIST"
# Pronunciations for the words in Caster's grammars that the lexicon lacks, as
# native Caster generates them on its first start.
[ -s "$DIST/model/user_lexicon.txt" ] || "$HERE/build-lexicon.sh" "$DIST"
# Where KAG's ffi.py looks for its library on Emscripten (see
# patches/kag-emscripten-platform.patch).
mkdir -p "$DIST/python/kaldi_active_grammar/exec/emscripten"
cp "$DIST/libkaldi-dragonfly.so" "$DIST/python/kaldi_active_grammar/exec/emscripten/"
cp "$HERE/caster_web.py" "$DIST/python/"
# The model files the page loads, with KAG's cache.
"$HERE/build-web-model.sh" "$DIST"
echo "Built $DIST"
