#!/bin/sh
# Builds Vosk (and Kaldi, OpenFST, OpenBLAS and CLAPACK under it) to
# WebAssembly with Emscripten, producing vosk.js and vosk.wasm.
#
#   ./build.sh [OUTDIR]
#
# OUTDIR defaults to ../dist. Sources and intermediate files go in $WORKDIR
# (default ./work), and Emscripten is installed there too unless emcc is
# already on $PATH. Each stage records a stamp file, so rerunning the script
# only redoes what hasn't finished. Delete $WORKDIR to start over.
#
# Needs: git, make, cmake, autoconf, automake, libtool, python3, gcc (OpenBLAS
# builds a helper with the host compiler) and network access.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(mkdir -p "${1:-$HERE/../dist}" && cd "${1:-$HERE/../dist}" && pwd)"
WORKDIR="$(mkdir -p "${WORKDIR:-$HERE/work}" && cd "${WORKDIR:-$HERE/work}" && pwd)"
JOBS="${JOBS:-$(nproc)}"
PREFIX="$WORKDIR/local"

EMSDK_VERSION=7.0.1
# Pinned to the revisions around the Vosk commit that numen/go.mod uses
# (github.com/alphacep/vosk-api/go v0.3.46-0.20230429023501-12f29a3415e4).
VOSK_REV=12f29a3415e4967e088ed09202bfb0007e5a1787
KALDI_REV=a25f216f5ce4eec5e45a6ab7651e20c9840a05cd     # vosk branch, 2023-04-17
# alphacep's 2021 OpenFST plus two later fixes that newer Clang needs.
OPENFST_REV=18e94e63870ebcf79ebb42b7035cd3cb626ec090
CLAPACK_REV=67d9d1aa7261a1a8b457af3f38ea974946935b02
OPENBLAS_REV=v0.3.28

# C++ code is built with native WebAssembly exceptions, which Kaldi needs.
# Every C++ object must use the same exception mode.
CXX_EH=-fwasm-exceptions

cd "$WORKDIR"

stamp() { touch "$WORKDIR/.done-$1"; }
done_() { [ -e "$WORKDIR/.done-$1" ]; }

fetch() { # fetch DIR URL REV
	if ! [ -d "$1" ]; then
		git clone --quiet "$2" "$1"
	fi
	git -C "$1" checkout --quiet --force "$3"
}

# Emscripten
if ! command -v emcc >/dev/null; then
	if ! done_ emsdk; then
		fetch emsdk https://github.com/emscripten-core/emsdk.git main
		./emsdk/emsdk install "$EMSDK_VERSION"
		./emsdk/emsdk activate "$EMSDK_VERSION"
		stamp emsdk
	fi
	# What emsdk_env.sh would set. Sourcing it doesn't work from dash (Debian
	# and Ubuntu's /bin/sh), which can't tell it where it is.
	export EMSDK="$WORKDIR/emsdk" EM_CONFIG="$WORKDIR/emsdk/.emscripten"
	export PATH="$EMSDK:$EMSDK/upstream/emscripten:$PATH"
fi
echo "Using $(emcc --version | head -n 1)"

# OpenBLAS supplies CBLAS. Its generic RISC-V target is plain C, which suits
# WebAssembly, once the RISC-V compiler flags are removed.
if ! done_ openblas; then
	fetch OpenBLAS https://github.com/OpenMathLib/OpenBLAS.git "$OPENBLAS_REV"
	git -C OpenBLAS apply "$HERE/patches/openblas-emscripten.patch"
	set -- ONLY_CBLAS=1 NOFORTRAN=1 NO_LAPACK=1 NO_LAPACKE=1 NO_SHARED=1 \
		USE_THREAD=0 USE_LOCKING=0 TARGET=RISCV64_GENERIC \
		CC=emcc HOSTCC=gcc AR=emar RANLIB=emranlib CFLAGS=-O3
	emmake make -C OpenBLAS -j"$JOBS" libs "$@"
	emmake make -C OpenBLAS install PREFIX="$PREFIX" "$@"
	stamp openblas
fi

# CLAPACK supplies LAPACK (and the reference BLAS that LAPACK calls), as C
# translated from Fortran by f2c, as in Vosk's own Linux builds.
if ! done_ clapack; then
	fetch clapack https://github.com/alphacep/clapack.git "$CLAPACK_REV"
	git -C clapack apply "$HERE/patches/clapack-f2c-signatures.patch"
	rm -rf clapack/build-wasm
	emcmake cmake -S clapack -B clapack/build-wasm -DCMAKE_BUILD_TYPE=Release \
		-DBUILD_TESTING=OFF \
		-DCMAKE_C_FLAGS="-O3 -Wno-implicit-function-declaration -Wno-implicit-int -Wno-int-conversion"
	emmake make -C clapack/build-wasm -j"$JOBS" f2c blas lapack
	mkdir -p "$PREFIX/lib"
	cp clapack/build-wasm/F2CLIBS/libf2c/libf2c.a \
		clapack/build-wasm/BLAS/SRC/libblas.a \
		clapack/build-wasm/SRC/liblapack.a "$PREFIX/lib/"
	stamp clapack
fi

if ! done_ openfst; then
	fetch openfst https://github.com/alphacep/openfst.git "$OPENFST_REV"
	(
		cd openfst
		autoreconf -i
		emconfigure ./configure --prefix="$PREFIX" --host=wasm32-unknown-emscripten \
			--enable-static --disable-shared --disable-bin \
			--enable-far --enable-ngram-fsts --enable-lookahead-fsts \
			CFLAGS=-O3 CXXFLAGS="-O3 $CXX_EH -DFST_NO_DYNAMIC_LINKING" LDFLAGS="$CXX_EH"
		emmake make -j"$JOBS"
		emmake make install
	)
	stamp openfst
fi

KALDI_DIRS="base matrix util feat tree gmm transform fstext hmm lat lm decoder
	cudamatrix nnet3 ivector online2 rnnlm"
if ! done_ kaldi; then
	fetch kaldi https://github.com/alphacep/kaldi.git "$KALDI_REV"
	git -C kaldi apply "$HERE/patches/kaldi-no-threads.patch"
	# Instead of running Kaldi's configure, which expects a native toolchain.
	cp "$HERE/kaldi.mk" kaldi/src/kaldi.mk
	for d in $KALDI_DIRS; do
		emmake make -C "kaldi/src/$d" -j"$JOBS" "kaldi-$d.a" PREFIX="$PREFIX"
	done
	stamp kaldi
fi

fetch vosk-api https://github.com/alphacep/vosk-api.git "$VOSK_REV"

# The Vosk C API functions that ../vosk-go calls, plus malloc and free.
FUNCTIONS="vosk_set_log_level vosk_model_new vosk_model_free vosk_model_find_word
	vosk_recognizer_new vosk_recognizer_new_grm vosk_recognizer_set_grm
	vosk_recognizer_set_max_alternatives vosk_recognizer_set_words
	vosk_recognizer_set_partial_words vosk_recognizer_accept_waveform
	vosk_recognizer_result vosk_recognizer_partial_result
	vosk_recognizer_final_result vosk_recognizer_reset vosk_recognizer_free
	malloc free"
exported=""
for f in $FUNCTIONS; do
	exported="$exported${exported:+,}_$f"
done

mkdir -p vosk-obj
for f in recognizer language_model model spk_model vosk_api; do
	em++ -O3 -std=c++17 $CXX_EH -Wno-deprecated-declarations -DFST_NO_DYNAMIC_LINKING \
		-DHAVE_CLAPACK -Ivosk-api/src -Ikaldi/src -Ikaldi/tools/CLAPACK -I"$PREFIX/include" \
		-c "vosk-api/src/$f.cc" -o "vosk-obj/$f.o" &
done
wait

libs=""
for d in online2 decoder ivector gmm tree feat lat lm rnnlm hmm nnet3 transform \
	cudamatrix matrix fstext util base; do
	libs="$libs kaldi/src/$d/kaldi-$d.a"
done
libs="$libs $PREFIX/lib/libfst.a $PREFIX/lib/libfstngram.a $PREFIX/lib/libopenblas.a
	$PREFIX/lib/liblapack.a $PREFIX/lib/libblas.a $PREFIX/lib/libf2c.a"

# The xerbla_ signature mismatch warning is expected: CLAPACK's LAPACK and
# OpenBLAS disagree on it, and it is only called when a routine is given
# invalid arguments.
# shellcheck disable=SC2086
em++ -O3 $CXX_EH vosk-obj/*.o $libs -o "$OUT/vosk.js" \
	-sMODULARIZE=1 -sEXPORT_NAME=createVosk -sENVIRONMENT=web,worker,node \
	-sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=5MB -sFORCE_FILESYSTEM=1 \
	-sEXPORTED_FUNCTIONS="$exported" \
	-sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,UTF8ToString,stringToNewUTF8

echo "Built $OUT/vosk.js and $OUT/vosk.wasm"
