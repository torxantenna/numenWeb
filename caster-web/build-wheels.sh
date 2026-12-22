#!/bin/sh
# Puts the Python packages Caster, Dragonfly and KAG need, beyond those that
# come with Pyodide, in OUTDIR/wheels:
#
# - pure Python wheels from PyPI, at pinned versions;
# - webrtcvad (WebRTC's voice activity detector, a C extension that Dragonfly's
#   Kaldi engine uses), built for Pyodide with pyodide-build, with
#   patches/webrtcvad-wasm32.patch.
#
#   ./build-wheels.sh OUTDIR
#
# pyodide-build needs the Python version Pyodide has (3.14). If uv is installed
# it provides one; otherwise python3.14 must be on $PATH. It also needs
# Emscripten 5.0.3: from $PATH, or kag-wasm/build.sh's in kag-wasm/work/emsdk,
# or else this installs it. Its files go in $WORKDIR/wheels (default
# ./work/wheels).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(mkdir -p "$1/wheels" && cd "$1/wheels" && pwd)"
WORK="${WORKDIR:-$HERE/work}/wheels"
PYODIDE_VERSION=314.0.8
PYODIDE_BUILD_VERSION=0.39.4
WEBRTCVAD_VERSION=2.0.14.post1
EMSDK_VERSION=5.0.3 # Pyodide 314.0.8's

# Dragonfly, Caster and KAG dependencies that Pyodide doesn't include. (It
# includes cffi, numpy, six, packaging, regex, future and setuptools.)
PURE="lark==1.3.1 tomlkit==0.15.3 appdirs==1.4.4 mock==5.2.0 pyperclip==1.11.0 ush==4.1.0"

mkdir -p "$WORK"
if command -v uv >/dev/null; then
	[ -d "$WORK/venv" ] || uv venv --quiet --python 3.14 "$WORK/venv"
	uv pip install --quiet --python "$WORK/venv/bin/python" "pyodide-build==$PYODIDE_BUILD_VERSION" pip
else
	[ -d "$WORK/venv" ] || python3.14 -m venv "$WORK/venv"
	"$WORK/venv/bin/pip" install --quiet "pyodide-build==$PYODIDE_BUILD_VERSION"
fi

# shellcheck disable=SC2086
"$WORK/venv/bin/python" -m pip download --quiet --no-deps --only-binary :all: -d "$OUT" $PURE

if ! ls "$OUT"/webrtcvad_wheels-*-pyemscripten_*.whl >/dev/null 2>&1; then
	if ! { command -v emcc >/dev/null && emcc --version | head -n 1 | grep -q " $EMSDK_VERSION "; }; then
		EMSDK="$HERE/kag-wasm/work/emsdk"
		if ! [ -e "$EMSDK/emsdk_env.sh" ]; then
			EMSDK="$WORK/emsdk"
			[ -d "$EMSDK" ] || git clone --quiet https://github.com/emscripten-core/emsdk.git "$EMSDK"
			"$EMSDK/emsdk" install "$EMSDK_VERSION"
			"$EMSDK/emsdk" activate "$EMSDK_VERSION"
		fi
		# shellcheck disable=SC1091
		EMSDK_QUIET=1 . "$EMSDK/emsdk_env.sh"
	fi
	"$WORK/venv/bin/pyodide" xbuildenv install "$PYODIDE_VERSION"
	rm -rf "$WORK/webrtcvad"
	mkdir -p "$WORK/webrtcvad"
	"$WORK/venv/bin/python" -m pip download --quiet --no-deps --no-binary :all: \
		-d "$WORK/webrtcvad" "webrtcvad-wheels==$WEBRTCVAD_VERSION"
	tar -xzf "$WORK/webrtcvad/webrtcvad_wheels-$WEBRTCVAD_VERSION.tar.gz" -C "$WORK/webrtcvad"
	(
		cd "$WORK/webrtcvad/webrtcvad_wheels-$WEBRTCVAD_VERSION"
		patch -p1 --quiet < "$HERE/patches/webrtcvad-wasm32.patch"
		"$WORK/venv/bin/pyodide" build -o "$OUT" .
	)
fi
ls "$OUT"
