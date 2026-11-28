# Kaldi build configuration for Emscripten (WebAssembly).
#
# This replaces the kaldi.mk that Kaldi's ./configure would generate; configure
# assumes a native toolchain. build.sh copies it to $KALDI_ROOT/src/kaldi.mk.
# PREFIX must be set to the directory that OpenFST was installed into.
#
# Math: CBLAS comes from OpenBLAS and LAPACK from alphacep's f2c CLAPACK, so we
# use Kaldi's HAVE_CLAPACK mode with the headers bundled in tools/CLAPACK.

CONFIGURE_VERSION := 14

DEBUG_LEVEL = 1
DOUBLE_PRECISION = 0

OPENFST_VER = 1.8.0
OPENFST_GE_10800 = 1
OPENFSTINC = $(PREFIX)/include
OPENFSTLIBS = $(PREFIX)/lib/libfst.a

AR = emar
AS = emcc
RANLIB = emranlib

CXXFLAGS = -std=c++17 -I.. -isystem $(OPENFSTINC) -O3 $(EXTRA_CXXFLAGS) \
           -Wall -Wno-sign-compare -Wno-unused-local-typedefs \
           -Wno-deprecated-declarations -Winit-self -Wno-mismatched-tags \
           -DKALDI_DOUBLEPRECISION=$(DOUBLE_PRECISION) \
           -DHAVE_CXXABI_H -DHAVE_CLAPACK -I../../tools/CLAPACK \
           -DUSE_KALDI_SVD -DFST_NO_DYNAMIC_LINKING \
           -fwasm-exceptions

LDFLAGS = $(EXTRA_LDFLAGS) -fwasm-exceptions
LDLIBS = $(EXTRA_LDLIBS)
