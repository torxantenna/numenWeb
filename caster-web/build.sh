#!/bin/sh
# Builds everything the Caster proof of concept runs into ./dist:
#
#   dist/libkaldi-dragonfly.so  KAG's native library, as a Pyodide side module
#   dist/tools/                 Kaldi's nnet3-am-copy, for Node
#   dist/wheels/                Python packages Pyodide doesn't include
#   dist/vm/                    the machine that the imitation Git Bash runs in
#   dist/python/                Caster, Dragonfly and KAG (patched)
#   dist/model/                 the Kaldi model, with pronunciations for
#                               Caster's words that it lacks (build-lexicon.sh)
#   dist/dictation/             smaller dictation graphs (build-dictation.sh)
#   dist/web-model/             the model files the page loads, but for the
#                               dictation graph (build-web-model.sh)
#
#   ./build.sh
#
# Then ./build-hf.sh dist writes the files for Hugging Face, in dist/hf.
#
#   ./build.sh site
#
# builds only what the page needs from here (the library, the wheels, the
# imitation Git Bash's machine and the Python code), then the page, in dist/site (build-site.sh). The model comes
# from Hugging Face, so it isn't needed; this is what the GitHub Pages workflow
# runs.
#
# The slow steps only run when their output is missing: kag-wasm/build.sh
# (most of an hour on four cores) if dist/libkaldi-dragonfly.so or
# dist/tools is, build-wheels.sh if dist/wheels is, vm/build-vm.sh
# (about two minutes) if dist/vm is, fetch-model.sh and
# build-lexicon.sh if dist/model is, and build-dictation.sh (about 10 minutes
# a graph) if dist/dictation is.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
TARGET="${1:-all}"
case "$TARGET" in all | site) ;; *) echo "usage: $0 [site]" >&2; exit 2 ;; esac
mkdir -p "$DIST"

[ -e "$DIST/libkaldi-dragonfly.so" ] && [ -e "$DIST/tools/nnet3-am-copy.js" ] ||
	"$HERE/kag-wasm/build.sh" "$DIST"
[ -d "$DIST/wheels" ] || "$HERE/build-wheels.sh" "$DIST"
[ -e "$DIST/vm/state.bin.br" ] || "$HERE/vm/build-vm.sh" "$DIST"

"$HERE/sources.sh" "$DIST"
# Where KAG's ffi.py looks for its library on Emscripten (see
# patches/kag-web.patch).
mkdir -p "$DIST/python/kaldi_active_grammar/exec/emscripten"
cp "$DIST/libkaldi-dragonfly.so" "$DIST/python/kaldi_active_grammar/exec/emscripten/"
cp "$HERE/caster_web.py" "$DIST/python/"

if [ "$TARGET" = site ]; then
	"$HERE/build-site.sh"
	exit
fi

if ! [ -d "$DIST/model" ]; then
	"$HERE/fetch-model.sh" "$DIST"
	# Pronunciations for the words in Caster's grammars that the lexicon
	# lacks, as native Caster generates them on its first start.
	"$HERE/build-lexicon.sh" "$DIST"
fi
[ -d "$DIST/dictation" ] || "$HERE/build-dictation.sh" "$DIST"
# The model files the page loads, with KAG's cache.
"$HERE/build-web-model.sh" "$DIST"
echo "Built $DIST"
