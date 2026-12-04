#!/bin/sh
# Builds smaller dictation graphs from the model's own language model, for the
# browser, in OUTDIR/dictation:
#
#   ./build-dictation.sh OUTDIR [THETA...]
#
# writes OUTDIR/dictation/Dictation-pruned-THETA.fst for each THETA (by
# default 3e-7 and 1e-7). The model's dictation graph, Dictation.fst, is 679 MB
# (237 MB with gzip), too much to download on each visit. It's compiled from
# the model's language model, G.fst (152 MB: a trigram model of 136,396 words),
# so this compiles smaller ones from pruned copies of it:
#
# 1. G.fst is converted to OpenGrm NGram's form (back-off arcs labelled
#    epsilon instead of #0), and made well-formed and normalized, which
#    OpenGrm's pruning needs (tools/ngramrenorm.py explains how). That alone
#    changes very little; see README.md.
# 2. OpenGrm's ngramshrink prunes it by relative entropy: THETA is the
#    threshold, and a larger THETA removes more n-grams. Every word stays.
# 3. It's converted back, and compiled with KAG's own compiler, as the
#    model's Dictation.fst was (tools/compile-dictation.py), with the lexicon
#    of OUTDIR/model.
#
# OpenFST and OpenGrm NGram are built natively, at pinned versions, in
# $WORKDIR/grm (default ./work/grm). Compiling a graph takes about 10 minutes.
#
# Needs OUTDIR/model (fetch-model.sh, build-lexicon.sh) and build-lexicon.sh's
# virtual environment, plus a C++17 compiler and make.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(cd "$1" && pwd)"
shift
THETAS="${*:-3e-7 1e-7}"
WORK="${WORKDIR:-$HERE/work}"
GRM="$WORK/grm"
MODEL="$OUT/model"
JOBS="${JOBS:-$(nproc)}"

OPENFST_VERSION=1.8.4
OPENFST_SHA256=a8ebbb6f3d92d07e671500587472518cfc87cb79b9a654a5a8abb2d0eb298016
NGRAM_VERSION=1.3.17
NGRAM_SHA256=0426b808119ad4b7a7095acd538afe6cfc69bd3227842104f086912e8dced8d4

mkdir -p "$GRM" "$OUT/dictation"
cd "$GRM"
PREFIX="$GRM/local"
fetch() { # fetch URL SHA256
	f="$(basename "$1")"
	if ! echo "$2  $f" | sha256sum -c --quiet >/dev/null 2>&1; then
		curl --fail --location --silent --show-error -o "$f" "$1"
		echo "$2  $f" | sha256sum -c --quiet
	fi
	tar -xzf "$f"
}
if ! [ -e .done-tools ]; then
	fetch "https://www.openfst.org/twiki/pub/FST/FstDownload/openfst-$OPENFST_VERSION.tar.gz" "$OPENFST_SHA256"
	fetch "https://www.opengrm.org/twiki/pub/GRM/NGramDownload/ngram-$NGRAM_VERSION.tar.gz" "$NGRAM_SHA256"
	# Shared libraries: statically linked OpenFST programs can't read the
	# FST types they don't use themselves.
	(cd "openfst-$OPENFST_VERSION" && ./configure --prefix="$PREFIX" --enable-grm CXXFLAGS=-O2 >/dev/null &&
		make -j"$JOBS" >/dev/null && make install >/dev/null)
	(cd "ngram-$NGRAM_VERSION" && ./configure --prefix="$PREFIX" CPPFLAGS="-I$PREFIX/include" \
		LDFLAGS="-L$PREFIX/lib" CXXFLAGS=-O2 >/dev/null && make -j"$JOBS" >/dev/null && make install >/dev/null)
	touch .done-tools
fi
export LD_LIBRARY_PATH="$PREFIX/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
B="$PREFIX/bin"

# 1. G.fst in OpenGrm's form: back-off arcs are labelled #0 in Kaldi's and
# epsilon in OpenGrm's. The words are words.base.txt's, without the words that
# build-lexicon.sh added.
WORDS="$MODEL/words.base.txt"
BACKOFF="$(awk '$1 == "#0" { print $2 }' "$WORDS")"
echo "$BACKOFF 0" > backoff-to-eps.pairs
echo "0 $BACKOFF" > eps-to-backoff.pairs
$B/fstrelabel --relabel_ipairs=backoff-to-eps.pairs "$MODEL/G.fst" |
	$B/fstsymbols --isymbols="$WORDS" --osymbols="$WORDS" |
	$B/fstarcsort --sort_type=ilabel > G.ngram.fst
python3 -I "$HERE/tools/ngramrenorm.py" G.ngram.fst G.norm.fst
$B/ngraminfo G.norm.fst | grep -E 'grams|well-formed|normalized'
$B/ngraminfo G.norm.fst | grep -q 'normalized *y'

for theta in $THETAS; do
	# 2. Prune.
	$B/ngramshrink --method=relative_entropy --theta="$theta" G.norm.fst "G.pruned-$theta.fst"
	echo "theta $theta: $($B/ngraminfo "G.pruned-$theta.fst" | grep -E 'grams' | awk '{ printf "%s %s  ", $4, $3 }')"
	# 3. Back to Kaldi's form, and compile, in a model directory of its own
	# (KAG writes Dictation.fst in the model directory). It links the model's
	# files, but copies its directories, which KAG's file search doesn't
	# follow links into.
	$B/fstrelabel --relabel_ipairs=eps-to-backoff.pairs "G.pruned-$theta.fst" |
		$B/fstarcsort --sort_type=ilabel > "G.kaldi-$theta.fst"
	dir="compile-$theta"
	rm -rf "$dir"
	mkdir -p "$dir/model"
	for f in "$MODEL"/*; do
		case "$(basename "$f")" in
		Dictation.fst | G.fst | g2p) ;;
		*) if [ -d "$f" ]; then cp -r "$f" "$dir/model/"; else ln -s "$f" "$dir/model/"; fi ;;
		esac
	done
	"$WORK/lexicon-venv/bin/python" -I "$HERE/tools/compile-dictation.py" \
		"$dir/model" "$dir/tmp" "G.kaldi-$theta.fst" 2>&1 | grep -v '^LOG\|^WARNING\|donat\|^    \|^$' || true
	mv "$dir/model/Dictation.fst" "$OUT/dictation/Dictation-pruned-$theta.fst"
	rm -rf "$dir"
done
ls -la "$OUT/dictation"
