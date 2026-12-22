#!/bin/bash
# Builds kaldi-active-grammar's native library, libkaldi-dragonfly (with the
# Kaldi fork, OpenFST, OpenBLAS and CLAPACK under it), to WebAssembly as a
# Pyodide side module. KAG's own Python code then loads it with cffi, as it
# loads libkaldi-dragonfly.so on Linux.
#
#   ./build.sh [OUTDIR]
#
# Writes OUTDIR/libkaldi-dragonfly.so (OUTDIR defaults to ../dist), and Kaldi's
# nnet3-am-copy as OUTDIR/tools/nnet3-am-copy.js, for Node. Sources and
# intermediate files go in $WORKDIR (default ./work), and Emscripten is
# installed there too unless the right version of emcc is already on $PATH.
# Each stage records a stamp file, so rerunning the script only redoes what
# hasn't finished. Delete $WORKDIR to start over.
#
# This follows ../../web/vosk-wasm/build.sh and uses its patches and kaldi.mk.
# The differences:
# - Emscripten must be the version Pyodide was built with, and everything is
#   compiled with -fPIC, because the result is loaded into Pyodide.
# - The Kaldi fork is daanzu's, at the revision KAG v3.2.0 was released with,
#   and it uses OpenFST 1.6.7 (see ../patches/openfst-1.6.7-libcxx.patch).
#
# Needs: git, make, cmake, autoconf, automake, libtool, python3, gcc, curl.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
VOSK_WASM="$HERE/../../web/vosk-wasm"
OUT="$(mkdir -p "${1:-$HERE/../dist}" && cd "${1:-$HERE/../dist}" && pwd)"
WORKDIR="$(mkdir -p "${WORKDIR:-$HERE/work}" && cd "${WORKDIR:-$HERE/work}" && pwd)"
JOBS="${JOBS:-$(nproc)}"
PREFIX="$WORKDIR/local"

# Pyodide 314.0.8 is built with Emscripten 5.0.3 (its pyodide-lock.json says
# "platform": "emscripten_5_0_3"); a side module must use the same version.
EMSDK_VERSION=5.0.3
# The Kaldi fork revision of kaldi-active-grammar v3.2.0, the version
# Dragonfly's Kaldi engine requires (see KAG's docs/native-revision-history.md).
KALDI_REV=e48aeed7c5f0df117a5d49f2ef00b19c135feccd
OPENFST_VERSION=1.6.7
OPENFST_SHA256=e21a486d827cde6a592c8e91721e4540ad01a5ae35a60423cf17be4d716017f7
CLAPACK_REV=67d9d1aa7261a1a8b457af3f38ea974946935b02
OPENBLAS_REV=v0.3.28

# Native WebAssembly exceptions, as Kaldi needs and as Pyodide uses.
CXX_EH=-fwasm-exceptions

cd "$WORKDIR"

stamp() { touch "$WORKDIR/.done-$1"; }
done_() { [ -e "$WORKDIR/.done-$1" ]; }

fetch() { # fetch DIR URL REV: a shallow checkout of one revision
	if ! [ -d "$1/.git" ]; then
		git init --quiet "$1"
		git -C "$1" remote add origin "$2"
	fi
	git -C "$1" fetch --quiet --depth 1 origin "$3"
	git -C "$1" checkout --quiet --force FETCH_HEAD
}

# Emscripten
if ! { command -v emcc >/dev/null && emcc --version | head -n 1 | grep -q " $EMSDK_VERSION "; }; then
	if ! done_ emsdk; then
		[ -d emsdk ] || git clone --quiet https://github.com/emscripten-core/emsdk.git
		./emsdk/emsdk install "$EMSDK_VERSION"
		./emsdk/emsdk activate "$EMSDK_VERSION"
		stamp emsdk
	fi
	# shellcheck disable=SC1091
	EMSDK_QUIET=1 . ./emsdk/emsdk_env.sh
fi
echo "Using $(emcc --version | head -n 1)"

# OpenBLAS (CBLAS) and CLAPACK (LAPACK), as for Vosk.
if ! done_ openblas; then
	fetch OpenBLAS https://github.com/OpenMathLib/OpenBLAS.git "$OPENBLAS_REV"
	git -C OpenBLAS apply "$VOSK_WASM/patches/openblas-emscripten.patch"
	set -- ONLY_CBLAS=1 NOFORTRAN=1 NO_LAPACK=1 NO_LAPACKE=1 NO_SHARED=1 \
		USE_THREAD=0 USE_LOCKING=0 TARGET=RISCV64_GENERIC \
		CC=emcc HOSTCC=gcc AR=emar RANLIB=emranlib CFLAGS="-O3 -fPIC"
	emmake make -C OpenBLAS -j"$JOBS" libs "$@"
	emmake make -C OpenBLAS install PREFIX="$PREFIX" "$@"
	stamp openblas
fi

if ! done_ clapack; then
	fetch clapack https://github.com/alphacep/clapack.git "$CLAPACK_REV"
	git -C clapack apply "$VOSK_WASM/patches/clapack-f2c-signatures.patch"
	rm -rf clapack/build-wasm
	emcmake cmake -S clapack -B clapack/build-wasm -DCMAKE_BUILD_TYPE=Release \
		-DBUILD_TESTING=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
		-DCMAKE_C_FLAGS="-O3 -fPIC -Wno-implicit-function-declaration -Wno-implicit-int -Wno-int-conversion"
	emmake make -C clapack/build-wasm -j"$JOBS" f2c blas lapack
	mkdir -p "$PREFIX/lib"
	cp clapack/build-wasm/F2CLIBS/libf2c/libf2c.a \
		clapack/build-wasm/BLAS/SRC/libblas.a \
		clapack/build-wasm/SRC/liblapack.a "$PREFIX/lib/"
	stamp clapack
fi

# OpenFST 1.6.7, the version the Kaldi fork uses, with the libraries KAG
# links (including fstscript) but not the programs.
if ! done_ openfst; then
	rm -rf "openfst-$OPENFST_VERSION"
	# openfst.org refuses some clients (GitHub's runners get 403), so, as Kaldi's
	# own build does, fall back to OpenSLR's copy (resource 2) and its mirror.
	# Any of them has to match the checksum.
	got=""
	for url in "https://www.openfst.org/twiki/pub/FST/FstDownload/openfst-$OPENFST_VERSION.tar.gz" \
		"https://www.openslr.org/resources/2/openfst-$OPENFST_VERSION.tar.gz" \
		"https://openslr.elda.org/resources/2/openfst-$OPENFST_VERSION.tar.gz"; do
		if curl --fail --location --silent --show-error -o openfst.tar.gz "$url" &&
			echo "$OPENFST_SHA256  openfst.tar.gz" | sha256sum -c --quiet; then
			got="$url"
			break
		fi
	done
	[ -n "$got" ] || { echo "Couldn't download OpenFST $OPENFST_VERSION" >&2; exit 1; }
	echo "OpenFST from $got"
	tar -xzf openfst.tar.gz
	(
		cd "openfst-$OPENFST_VERSION"
		patch -p1 --quiet < "$HERE/../patches/openfst-1.6.7-libcxx.patch"
		autoreconf -fi # its config.sub predates Emscripten
		emconfigure ./configure --prefix="$PREFIX" --host=wasm32-unknown-emscripten \
			--enable-static --disable-shared --with-pic \
			--enable-far --enable-ngram-fsts --enable-lookahead-fsts \
			CFLAGS="-O3 -fPIC" CXXFLAGS="-O3 -fPIC $CXX_EH -std=c++14 -DFST_NO_DYNAMIC_LINKING" \
			LDFLAGS="$CXX_EH"
		for d in include lib script extensions; do
			emmake make -C "src/$d" -j"$JOBS" install
		done
	)
	stamp openfst
fi

KALDI_DIRS="base matrix util feat tree gmm transform fstext hmm lat lm decoder
	cudamatrix nnet2 nnet3 chain ivector online2 rnnlm"
if ! done_ kaldi; then
	fetch kaldi https://github.com/daanzu/kaldi-fork-active-grammar.git "$KALDI_REV"
	git -C kaldi apply "$VOSK_WASM/patches/kaldi-no-threads.patch"
	# Vosk's kaldi.mk, for OpenFST 1.6.7 and C++14, as the fork expects.
	sed -e 's/^OPENFST_VER = .*/OPENFST_VER = 1.6.7/' \
		-e 's/^OPENFST_GE_10800 = 1/OPENFST_GE_10600 = 1/' \
		-e 's/-std=c++17/-std=c++14/' \
		-e 's/-fwasm-exceptions$/-fwasm-exceptions -fPIC/' \
		"$VOSK_WASM/kaldi.mk" > kaldi/src/kaldi.mk
	for d in $KALDI_DIRS; do
		emmake make -C "kaldi/src/$d" -j"$JOBS" "kaldi-$d.a" PREFIX="$PREFIX"
	done
	stamp kaldi
fi

# KAG's own C++ code, in the fork's src/dragonfly.
if ! done_ dragonfly; then
	objs="$(sed -n 's/^OBJFILES = //p' kaldi/src/dragonfly/Makefile)"
	# shellcheck disable=SC2086
	emmake make -C kaldi/src/dragonfly -j"$JOBS" $objs PREFIX="$PREFIX"
	stamp dragonfly
fi

libs=""
for d in online2 decoder ivector nnet2 chain nnet3 gmm tree feat lat lm rnnlm hmm \
	transform cudamatrix matrix fstext util base; do
	libs="$libs kaldi/src/$d/kaldi-$d.a"
done
libs="$libs $PREFIX/lib/libfstscript.a $PREFIX/lib/libfst.a $PREFIX/lib/libfstngram.a
	$PREFIX/lib/libopenblas.a $PREFIX/lib/liblapack.a $PREFIX/lib/libblas.a $PREFIX/lib/libf2c.a"

# A side module exports all its symbols. Emscripten links its inputs with
# --whole-archive for that, but OpenBLAS and CLAPACK both define a few BLAS
# helpers, so the libraries are linked normally, as on Linux: only what KAG's
# objects need.
# shellcheck disable=SC2086
em++ -O3 $CXX_EH -sSIDE_MODULE=1 kaldi/src/dragonfly/*.o -Wl,--no-whole-archive $libs \
	-o "$OUT/libkaldi-dragonfly.so"
echo "Built $OUT/libkaldi-dragonfly.so"

# Kaldi's nnet3-am-copy, for preparing the model at build time
# (../build-web-model.sh), as a Node program with direct access to files. It
# uses the libraries above, so no native Kaldi build is needed.
mkdir -p "$OUT/tools"
libs=""
for d in nnet3 cudamatrix lat fstext hmm tree util matrix base; do
	libs="$libs kaldi/src/$d/kaldi-$d.a"
done
# shellcheck disable=SC2086
em++ -O2 $CXX_EH -std=c++14 -DFST_NO_DYNAMIC_LINKING -DHAVE_CLAPACK -DKALDI_DOUBLEPRECISION=0 \
	-Ikaldi/src -Ikaldi/tools/CLAPACK -I"$PREFIX/include" \
	kaldi/src/nnet3bin/nnet3-am-copy.cc $libs "$PREFIX/lib/libfst.a" \
	"$PREFIX/lib/libopenblas.a" "$PREFIX/lib/liblapack.a" "$PREFIX/lib/libblas.a" "$PREFIX/lib/libf2c.a" \
	-sNODERAWFS=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=5MB -o "$OUT/tools/nnet3-am-copy.js"
echo "Built $OUT/tools/nnet3-am-copy.js"
