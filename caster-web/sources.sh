#!/bin/sh
# Fetches Caster, Dragonfly and kaldi-active-grammar's Python package at pinned
# revisions, applies the patches in patches/, and puts the Python code that
# Pyodide runs in OUTDIR/python:
#
#   OUTDIR/python/Caster/                Caster's repository (it runs from there)
#   OUTDIR/python/dragonfly/             the dragonfly package
#   OUTDIR/python/kaldi_active_grammar/  KAG's Python package
#
#   ./sources.sh OUTDIR
#
# Checkouts go in $WORKDIR/src (default ./work/src).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$1"
SRC="${WORKDIR:-$HERE/work}/src"

CASTER_REV=2b9deab8ed37223b2beb50cab2f75a8dee8c6e9e    # master, 2026-10-03
DRAGONFLY_REV=8d09b2ea0956b941d66066b9283d67dd18693835 # master, 2026-08-07
KAG_REV=32407283939f5b7667e85369391b0f0230cd246a       # v3.2.0, which Dragonfly requires

fetch() { # fetch DIR URL REV: a shallow checkout of one revision, with patches
	dir="$SRC/$1"
	if ! [ -d "$dir/.git" ]; then
		git init --quiet "$dir"
		git -C "$dir" remote add origin "$2"
	fi
	git -C "$dir" fetch --quiet --depth 1 origin "$3"
	git -C "$dir" checkout --quiet --force FETCH_HEAD
	git -C "$dir" clean --quiet -fdx
	shift 3
	for p in "$@"; do
		git -C "$dir" apply "$HERE/patches/$p"
	done
}

mkdir -p "$SRC"
fetch Caster https://github.com/dictation-toolbox/Caster.git "$CASTER_REV" \
	caster-errno-enoent.patch
fetch dragonfly https://github.com/dictation-toolbox/dragonfly.git "$DRAGONFLY_REV" \
	dragonfly-web.patch
fetch kaldi-active-grammar https://github.com/daanzu/kaldi-active-grammar.git "$KAG_REV" \
	kag-emscripten-platform.patch

rm -rf "$OUT/python"
mkdir -p "$OUT/python"
tar -cf - --exclude=.git -C "$SRC" Caster | tar -xf - -C "$OUT/python"
cp -r "$SRC/dragonfly/dragonfly" "$OUT/python/"
cp -r "$SRC/kaldi-active-grammar/kaldi_active_grammar" "$OUT/python/"
find "$OUT/python" -name __pycache__ -prune -exec rm -rf {} +
echo "Wrote $OUT/python"
