# Numen on the web

A web page that lets people try Numen without installing it. It runs Numen
itself, compiled to WebAssembly, along with the Vosk speech recognizer and its
model. It listens through the browser's microphone and shows the keys Numen
would press instead of pressing them. Audio never leaves the browser.

## How it works

```
Page (app/index.html)
│  microphone → AudioWorklet (app/mic-worklet.js): resample to 16 kHz 16-bit mono
│  shows phrases and actions
└── Web Worker (app/worker.js, app/numen-web.js)
    ├── numen.wasm     numen's own main(), compiled with GOOS=js GOARCH=wasm
    │   ├── vosk-go    stand-in for the cgo Vosk binding, calling vosk.wasm
    │   └── fs         app/numen-fs.js: Go's file access, backed by ↓
    └── vosk.js/.wasm  Emscripten build of libvosk (Vosk + Kaldi + OpenFST +
                       OpenBLAS + CLAPACK), and its in-memory filesystem:
          /usr/share/vosk-models/small-en-us  the model, from Hugging Face
          /etc/numen/phrases                  numen's default phrase files
          /dev/numen/microphone               audio from the page
          /dev/numen/dotool                   the actions numen performs
          /dev/numen/phraselog                the phrases numen recognizes
          /tmp/numen-pipe                     numen's control pipe
```

The page runs Numen's actual `main()` as if from the command line:

```
numen --audio=/dev/numen/microphone --phraselog=/dev/numen/phraselog
```

It loads the default phrase files and performs actions with its uinput handler,
which writes `dotool` commands. In the browser, each of those uses an
interface Numen already has:

- **Files.** Go's WebAssembly port does all file access through a Node-style
  `fs` object provided by JavaScript. `numen-fs.js` implements it on top of
  Emscripten's in-memory filesystem, the same one Vosk loads the model from, so
  Numen finds its model and phrase files at their usual paths.
- **Microphone.** `--audio` normally reads a recording. `/dev/numen/microphone`
  is a special file that never ends: reads wait until the page sends more
  audio.
- **Actions.** The uinput handler writes `dotool` commands to dotool's standard
  input. In the browser it writes them to `/dev/numen/dotool` instead, and the
  page displays them.
- **Recognized phrases.** `--phraselog` writes them to `/dev/numen/phraselog`.

Go's WebAssembly target can't use cgo, so the real Vosk binding can't be
compiled for it. `vosk-go/` has the same module path and API, and each function
calls the matching C function exported by the Emscripten build. `go.work` swaps
it in for the web build only, so `numen/vox` is compiled unchanged. Numen and
Vosk run in the same Web Worker, so these calls are synchronous, as they are
with cgo.

### Changes to numen/

There are no processes or named pipes in a browser, so `numen/` has two small
platform files:

- `sys.go` keeps the native behaviour for everything but `GOOS=js`.
- `sys_js.go` provides the browser versions of three things: creating the
  control pipe (`mkfifo`), the signals Numen stops on, and starting `dotool` or
  `gadget` (`startProgram`).

`numen.go` and `handler.go` call these instead of `syscall.Mkfifo` and
`exec.Command`. Otherwise Numen's code is untouched, and `numen/test/test.sh`
passes as before.

Actions that run shell commands (`run`, `eval`, `set`, `pen`) can't work in a
browser. Numen prints a warning for them, and the page shows a note instead.
Among the default phrases, these are mostly the transcription commands in
`voice.phrases`, which format text with shell scripts.

### The model

The page downloads the speech model numen uses by default,
`vosk-model-small-en-us-0.15` (41 MB), from a copy on Hugging Face
([ambind/vosk-model-small-en-us-0.15](https://huggingface.co/ambind/vosk-model-small-en-us-0.15)),
not from the site that serves the page. alphacephei.com, which publishes the
model, doesn't let other sites download it; Hugging Face does (it sends CORS
headers). This keeps the model out of `dist/`, so the page can be served from
any static host.

`MODEL` in `app/numen-web.js` has its URL, which is pinned to a commit of that
copy, and the SHA-256 of alphacephei.com's original zip. The worker refuses a
download that doesn't match. It then keeps the model in Cache Storage, because
Hugging Face tells browsers not to cache it, so a return visit doesn't download
it again. It unpacks the zip itself, with the browser's `DecompressionStream`.

To use another copy, upload the same zip somewhere that sends
`Access-Control-Allow-Origin` and change the URL; the checksum stays the same.

## Hosting

The `server` stage of `Dockerfile` builds everything and serves it with
[Caddy](https://caddyserver.com). From the top of the repository:

```bash
docker build -f web/Dockerfile -t numen-web .
```

```bash
docker run --rm -p 8080:80 numen-web
```

Then open http://localhost:8080. `./docker.sh serve` does both. It also
passes `git describe` as the version Numen reports, since `.git` isn't in the
Docker build.

Browsers only let a page use the microphone over HTTPS or on `localhost`, so
for anything else you need HTTPS:

- **Caddy does it.** Point a domain name at the server, open ports 80 and 443,
  and set `SITE_ADDRESS`. Caddy gets and renews a certificate automatically,
  and keeps it in `/data`:

  ```bash
  docker run -d --restart unless-stopped -p 80:80 -p 443:443 -p 443:443/udp \
    -e SITE_ADDRESS=numen.example.com -v numen-caddy:/data numen-web
  ```

- **Behind your own reverse proxy** that handles HTTPS, run the image as in
  the first example and proxy to port 80.

Serving details, in `server/Caddyfile`:

- **Compression.** `compress.sh` writes Brotli and gzip copies of the large
  files when the image is built. Caddy sends those copies, so a first visit
  downloads about 1.6 MB with Brotli instead of 7.2 MB, plus the 41 MB model
  from Hugging Face, which is already compressed. Browsers only ask for Brotli
  over HTTPS, so plain HTTP gets gzip (2.2 MB).
- **Caching.** Every response says `Cache-Control: no-cache`, so browsers keep
  their copies but check with the server each time. Return visits then cost a
  few requests answered with 304 Not Modified, and a new version is picked up
  straight away.

The slow `vosk` stage is cached separately, and rebuilds only when `vosk-wasm/`
changes. A change to Numen or the page rebuilds just the `app` and `server`
stages.

## Building

### With Docker

If you have Docker, you don't need anything else:

```bash
./docker.sh
```

`docker.sh` builds the `dev` stage of `Dockerfile` (Go, Emscripten, the C/C++
build tools, and Playwright with Chromium). It then runs `build.sh` in it as you,
with the repository mounted, so the results land in `dist/`. Use
`./docker.sh test` to run the tests and `./docker.sh shell` for a shell in the
same environment. The first build of the image downloads a few GB.

### Without Docker

You need Go, Node, git, make, cmake, autoconf, automake, libtool, python3 and
gcc. `vosk-wasm/build.sh` installs Emscripten itself (pinned to
7.0.1) unless `emcc` is already on your `PATH`.

```bash
./build.sh
```

This builds `vosk.wasm` the first time (several minutes, in `vosk-wasm/work`),
then Numen, and puts everything in `dist/`. To try it, serve `dist` over HTTP:

```bash
python3 -m http.server -d dist
```

Then open http://localhost:8000.

## Testing

```bash
./test.sh
```

1. Runs Numen's own test recording and phrases (`numen/test`) through `--audio`
   in Node. It checks the same phrases that `numen/test/test.sh` checks.
2. Feeds `test/speech.wav` (synthesized with espeak-ng) through the microphone
   path, using the default phrases, in Node. It checks the `dotool` commands,
   for example that "troy cap" gives `key ctrl+x:c`.
3. Opens the page in headless Chromium, with `test/speech.wav` standing in for
   the microphone. It clicks "Start listening" and checks what the page shows.
   To run this against a running server, such as the Docker image, set
   `BASE_URL`:

   ```bash
   BASE_URL=http://localhost:8080/ node test/test-browser.js
   ```

The tests need Node, and the browser test needs Playwright with Chromium. They
use the same model as the page: `test/model.js` downloads it the first time,
checks it and keeps it in `cache/`. The browser test answers the page's request
for the model with that copy, then checks that the worker cached it.

## Files

| Path | What it is |
|---|---|
| `app/` | The page, its worker, the `fs` adapter and the microphone worklet |
| `vosk-go/` | The browser version of the Vosk Go binding |
| `go.work` | Builds `numen/` with `vosk-go/` |
| `vosk-wasm/build.sh` | Builds `vosk.js` and `vosk.wasm`, dependencies included, at pinned revisions |
| `vosk-wasm/kaldi.mk` | Kaldi build configuration for Emscripten (instead of Kaldi's `configure`) |
| `vosk-wasm/patches/` | Small source patches for WebAssembly (see below) |
| `test/` | Test runners, the test recording, and `model.js`, which gets the model for them |
| `compress.sh` | Writes Brotli and gzip copies of `dist/` for the web server |
| `Dockerfile`, `docker.sh` | The build environment and the server image |
| `server/Caddyfile` | The web server's configuration |
| `../.dockerignore` | Keeps build output and `.git` out of the Docker build |

## Patches to Vosk's dependencies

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

- Port the shell scripts that the transcription phrases use (`scripts/tweak`,
  `scripts/transcripts`), so commands like "scribe" show formatted text.
- Try it with real voices and microphones in Chrome, Firefox and Safari.
