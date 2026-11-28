# Numen on the web

The goal is a web page that lets people try Numen without installing it: it
listens through the browser's microphone, runs Numen's own recognition code,
and shows the command that was recognized instead of performing it.

This directory is currently a **proof of concept** of the hard part: running
Numen's Go code and the Vosk speech recognizer it depends on as WebAssembly.
It recognizes Numen's test recording (`numen/test/test.wav`) in Node and in
headless Chromium with the same result as `numen/test/test.sh`.

## How it works

```
Web Worker
├── numen-poc.wasm   Go (GOOS=js GOARCH=wasm): numen/vox, phrasesplit, and a driver
│   └── vosk-go      stand-in for github.com/alphacep/vosk-api/go, via syscall/js
└── vosk.js/.wasm    Emscripten build of libvosk's C API (Vosk + Kaldi + OpenFST
    │                + OpenBLAS + CLAPACK)
    └── /model       vosk-model-small-en-us-0.15, unpacked into the in-memory FS
```

Go's WebAssembly target can't use cgo, so the real Vosk binding can't be
compiled for it. `vosk-go` is a package with the same module path and API as the
real binding. Each function calls the matching C function exported by the
Emscripten module (for example, `AcceptWaveform` copies the audio into the
module's memory and calls `_vosk_recognizer_accept_waveform`). The PoC's
`go.mod` swaps it in with a `replace` directive, so `numen/vox/vox.go` is
compiled unchanged.

Both modules run in the same Web Worker, so these calls are synchronous, as they
are with cgo. Numen's blocking "read a chunk, accept it, check the result" loop
can therefore work as it does now.

| Path | What it is |
|---|---|
| `vosk-wasm/build.sh` | Builds `vosk.js` and `vosk.wasm`, dependencies included, with pinned revisions |
| `vosk-wasm/kaldi.mk` | Kaldi build configuration for Emscripten (instead of Kaldi's `configure`) |
| `vosk-wasm/patches/` | Small source patches for WebAssembly (see below) |
| `vosk-go/` | The stand-in Vosk binding |
| `poc/main.go` | Go driver: runs audio through `vox` configured as in `numen.go` |
| `poc/loader.js` | Instantiates Vosk, unpacks the model, starts the Go program |
| `poc/worker.js`, `poc/index.html` | The browser page and its worker |
| `poc/run-node.js`, `poc/test-browser.js`, `test.sh` | Tests |

## Building

### With Docker

If you have Docker, you don't need anything else:

```bash
./docker.sh
```

`docker.sh` builds an image from `Dockerfile` (Go, Emscripten, the C/C++ build
tools, and Playwright with Chromium), then runs `build.sh` in it as you, with
the repository mounted. Use `./docker.sh test` to run the tests and
`./docker.sh shell` for a shell in the same environment. The first build of the
image downloads a few GB.

### Without Docker

You need Go, Node, git, make, cmake, autoconf, automake, libtool, python3, gcc,
curl and unzip. `vosk-wasm/build.sh` installs Emscripten itself (pinned to
7.0.1) unless `emcc` is already on your `PATH`.

```bash
./build.sh
```

This builds `vosk.wasm` the first time (several minutes, in `vosk-wasm/work`),
then the Go program, downloads and checks the model, and puts everything in
`dist/`. To try it in a browser:

```bash
python3 -m http.server -d dist
```

Then open http://localhost:8000.

## Testing

```bash
./test.sh
```

This runs the recording through the Node build, then through the page in
headless Chromium (with Playwright), and checks that the actions are
`n u m e n`, as `numen/test/test.sh` expects.

## Patches to the dependencies

- **OpenBLAS**: the build uses its generic RISC-V target, which is plain C, and
  removes that target's RISC-V compiler flags.
- **CLAPACK**: CLAPACK declares libf2c's `s_copy` and `s_cat` as returning `int`,
  but libf2c defines them as `void`. Natively that mismatch is harmless; in
  WebAssembly a call through a mismatched signature traps. libf2c's definitions
  now return `int`.
- **Kaldi**: the iVector extractor computes its derived variables on several
  threads when the model loads. A WebAssembly build without threads can't
  create them, so that step runs sequentially under Emscripten.
- **OpenFST**: uses alphacep's later commit, which fixes two errors that current
  Clang reports.

There is still one linker warning, for `xerbla_`. CLAPACK and OpenBLAS disagree
on its signature, but it is only called when a BLAS or LAPACK routine is given
invalid arguments.

## What's left

1. Move Numen's phrase parsing, action handling and main loop out of package
   `main` into an importable package. Keep the changes small, so the `numen/`
   subtree can still take upstream updates.
2. Add a display-only `Handler` that shows actions instead of performing them.
3. Capture the microphone with `getUserMedia` and an `AudioWorklet`, resample
   to 16 kHz 16-bit mono, and stream 4096-byte chunks to the worker.
4. Serve and cache the model (about 40 MB compressed, 68 MB unpacked).
