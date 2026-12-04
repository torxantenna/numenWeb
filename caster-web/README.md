# Caster in WebAssembly: proof of concept

Can [Caster](https://github.com/dictation-toolbox/Caster) run in a web page, as
Numen does in `../web`? This directory shows that it can. It runs Caster,
[Dragonfly](https://github.com/dictation-toolbox/dragonfly) and Dragonfly's
Kaldi speech recognition engine,
[kaldi-active-grammar](https://github.com/daanzu/kaldi-active-grammar) (KAG),
under [Pyodide](https://pyodide.org) (CPython compiled to WebAssembly). Here it
runs in Node and recognizes WAV files; there is no page yet.

Caster isn't really Windows-only. Its CI tests it on Linux and macOS, and on
Linux it uses Dragonfly's Kaldi engine. What is Windows-specific is the Dragon
and Windows Speech Recognition engines, keyboard and mouse output, window
management, AutoHotkey helpers and some application rules. As in Numen's web
demo, a page shows the keys instead of pressing them.

## Results

`test.sh` runs six phrases, synthesized with espeak-ng (`test/wav/`), through
Caster with the Kaldi engine in WebAssembly. Caster hears the same words as with
the native Linux build of KAG, given the recordings in the same order, and
presses the same keys:

| Phrase | Heard | Keys |
|---|---|---|
| numb forty two | numb forty two | `type 42` |
| say hello world | say hello world | `type hello world` |
| sauce | sauce | `key Up` |
| arch brov char | arch brov char | `type a`, `type b`, `type c` |
| dot tau com | dot two tau com | `type .`, `type .`, `key Escape`, `key End`, `type ,`, `key Return` |
| lease ross | lease ross | `key Left`, `key Right` |

The mistake is the native build's too. "dot tau com" is borderline, and what
Kaldi hears depends on what it heard before: "dot two tau com" as the first
utterance, or after the four before it here, but "dot tau com" right after
"sauce" alone. That isn't
speaker adaptation, which Dragonfly doesn't carry between utterances by default
(`save_adaptation_state`), nor a change in which rules are active, which is the
same each time. The likeliest cause is KAG's decoding graph, which is expanded
lazily and kept between utterances, but I haven't confirmed it. Synthesized
speech is a hard case for a model trained on people.

On a 4-core cloud machine, in Node 22:

| | WebAssembly | Native |
|---|---|---|
| Recognition | 0.40–0.56× real time | about 0.3× real time |
| Starting the engine and Caster, with KAG's cache | 8.2 s | |
| Memory | 1.1 GB (mostly the dictation graph) | |

The WebAssembly build uses one thread and no SIMD.

## How it works

```
Node (or, later, a Web Worker)
└── Pyodide 314.0.8 (Python 3.14)
    ├── caster_web.py        what a browser lacks (below), then Caster's _caster.py
    ├── Caster               unchanged, but for one patch
    ├── Dragonfly            its Kaldi engine and a web keyboard
    ├── kaldi_active_grammar KAG's Python code, which loads with cffi ↓
    └── libkaldi-dragonfly.so  KAG's C++ code and daanzu's Kaldi fork (with
                               OpenFST, OpenBLAS, CLAPACK), as a Pyodide side module
```

KAG's Python code loads its native library with cffi's `dlopen`, on every
platform. Pyodide includes cffi, and can `dlopen` a WebAssembly side module
built with the same Emscripten version, C++ exceptions included. So KAG's
Python code runs unchanged; only the library is rebuilt.
`kag-wasm/build.sh` builds it the way `../web/vosk-wasm/build.sh` builds Vosk,
reusing its patches. KAG compiles Dragonfly grammars to FSTs in that library,
in memory, so no Kaldi programs are needed.

`caster_web.py` provides what a browser lacks, where Caster and Dragonfly
expect it:

- **Keyboard.** Dragonfly picks its keyboard by platform. Under Pyodide
  (`sys.platform == "emscripten"`) it now uses a web keyboard that passes key
  events, with the X11 key names of its xdotool keyboard, to a handler. The test
  runner shows them as xdotool-style commands, like the dotool commands in
  Numen's demo.
- **Microphone.** Dragonfly's Kaldi engine imports `sounddevice` (PortAudio)
  for its microphone class, so a stand-in module satisfies the import. Audio is
  passed to the engine directly; see "What's left".
- **Threads.** Pyodide has none. KAG compiles grammars on a thread pool, which
  here runs its tasks one after another. The Kaldi engine already runs
  Dragonfly's timers from its recognition loop; the text engine uses a thread,
  so here it does the same as the Kaldi engine.
- **Other processes.** Caster starts its HUD, a separate Qt program it talks
  to over XML-RPC. Here Caster's messages go to a handler instead, which a page
  could show.
- **pip.** Caster checks that its dependencies are installed with pip, and
  after warning that they aren't, waits 10 seconds for you to read it. Here
  they're loaded from source, so the check is skipped.
- **Pronunciations.** 54 of the words in Caster's default grammars aren't in
  the model's lexicon, such as "brov", "stoosh" and "sikuli". On Caster's first
  start, KAG generates pronunciations for them with g2p_en and saves them in
  the model's `user_lexicon.txt`; later starts find them there. In the browser
  g2p_en isn't installed, so `build-lexicon.sh` runs native Caster once at
  build time to do the same, and the browser starts from the model as it is
  after a native first start.

  g2p_en needs NLTK's part-of-speech tagger, and the model includes its data
  in the format NLTK used until 3.8.1. NLTK 3.9 and later want another format,
  and g2p_en fails, so a native installation made today (which gets the
  latest NLTK) doesn't get these pronunciations, and can't recognize those
  words. `build-lexicon.sh` pins NLTK 3.8.1, as when the model was released.

  (g2p_en also works under Pyodide: 5.4 MB of wheels, 9 MB of NLTK data and
  5.6 s to load, with NLTK's current `averaged_perceptron_tagger_eng` data,
  `jaraco.functools` and an `os.geteuid` stand-in. It would only be needed to
  add words in the browser.)

### The model

`build-web-model.sh` puts the model files that the page would load, and the
tests use, in `dist/web-model`:

- **Only the files KAG reads.** KAG keeps "base" copies of its lexicon tables,
  to rebuild the lexicon from when `user_lexicon.txt` changes. That doesn't
  happen in the browser, so they're left out (but `words.base.txt`, which KAG
  also reads at start-up). So are `G.fst`, the language model the dictation
  graph was built from, and the `g2p/` data.
- **The acoustic model, `final.mdl`, without its training-only branch.**
  Chain models are trained with a second output (`output-xent`) that
  recognition never uses. Kaldi's `nnet3-am-copy`, built for Node from the
  same libraries (`dist/tools`), removes it: 70.6 MB becomes 63.8 MB. The
  words recognized are the same, natively and in WebAssembly; scores differ
  around the seventh significant digit, from float rounding, as Kaldi plans the
  computation differently without the branch.
- **KAG's cache.** KAG checks the model's files against `file_cache.json`, and
  rebuilds the lexicon FST and tables if it's missing or out of date; it keeps
  compiled grammar rules in `cache/`, named by their content (25 files, 3 MB
  for Caster). The build starts Caster once, in Node, to fill both, so the page
  needn't. The entries depend on files' names and contents, not their paths.
  Starting then compiles nothing, and running changes nothing.

Without the dictation graph, `dist/web-model` is 134.5 MB, or 79.7 MB as a tar
compressed with Brotli (quality 11), as Numen's demo serves its model. The
acoustic model is most of that: 55.5 MB with Brotli. The dictation graph,
still the original, adds 679 MB (237 MB with gzip); see "What's left".

### Patches

All small, and all likely to be wanted upstream:

- **Caster** (`caster-errno-enoent.patch`): compares error numbers with
  `errno.ENOENT` instead of 2, its value on Linux and Windows. In Emscripten
  it's 44, so Caster didn't create its settings files on first run.
- **Dragonfly** (`dragonfly-web.patch`): adds the web keyboard. Its Kaldi engine
  refuses to run on 32-bit Python, because KAG's binaries are 64-bit; that
  doesn't apply to a wasm32 build of KAG.
- **KAG** (`kag-web.patch`): recognizes the Emscripten platform, and finds its
  library in `exec/emscripten/`. It also adds the noise words (`<unk>`,
  `!SIL`) to the top-level FST in sorted order. They're in a `frozenset`, whose
  order depends on Python's per-process hash seed, so the FST, and the cache
  file it's saved as, came in two versions, and on about half of starts KAG
  compiled it again (natively too, where it costs little).
- **OpenFST 1.6.7** (`openfst-1.6.7-libcxx.patch`): two fixes for current
  Clang and libc++. A copy constructor names a member that doesn't exist, and
  `synchronize.h` uses `std::basic_string<int>`, for which libc++ no longer
  provides `std::char_traits`.
- **webrtcvad** (`webrtcvad-wasm32.patch`): WebRTC's voice activity detector,
  which the Kaldi engine uses, needs to know that wasm32 is a little-endian
  32-bit architecture.

### Versions

Dragonfly's Kaldi engine requires KAG 3.2.0, so KAG's Python code is that
release, and the Kaldi fork is the revision it was released with. KAG's master
branch has since changed its API incompatibly (for example, grammar activity is
now a list of rule IDs), and Dragonfly doesn't support that yet. Caster and
Dragonfly are their master branches. `sources.sh` and `kag-wasm/build.sh` pin
all of them.

## What's left for a web demo

- **A smaller dictation graph.** `Dictation.fst` is 679 MB (237 MB with
  gzip), far too much to download on each visit. It's only used for the
  free-text slots in Caster's rules (`<dictation>`, as in "say …"): commands
  are compiled from the lexicon, which stays whole. KAG can compile a
  dictation graph from any language model whose words are in the model's
  lexicon (`Compiler.compile_agf_dictation_fst`), so the plan is a smaller,
  different one. That makes dictation differ from native Caster's, so the page
  should say so. Loading the graph is also most of the 4.4 s it takes to start
  the engine.
- **The microphone.** Dragonfly's recognition loop (`do_recognition`) waits for
  audio, so it would block the worker's event loop. Instead, the AudioWorklet
  can write into a SharedArrayBuffer that Python reads, waiting with
  `Atomics.wait` when it's empty. That needs cross-origin isolation
  (`Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers),
  which Caddy can send. Dragonfly's VAD collector (`VADAudio.vad_collector`)
  takes any source of audio blocks, so the rest of the engine's loop stays as
  it is. JavaScript Promise Integration would also work, but not in every
  browser.
- **The page.** Like Numen's: download progress, a "Start listening" button,
  what Caster heard, its messages (instead of the HUD), and the keys. It could
  also type into a text box on the page. Caster's application-specific rules
  could be shown by pretending a window is in front.

## Building

You need git, make, cmake, autoconf, automake, libtool, python3, gcc, curl,
unzip, Node, and Python 3.14 (or uv, which installs it) for pyodide-build.
`kag-wasm/build.sh` installs Emscripten 5.0.3, the version Pyodide 314.0.8 is
built with, unless it's already on your `PATH`.

```bash
./build.sh
```

This builds `libkaldi-dragonfly.so` the first time (most of an hour on four
cores, in `kag-wasm/work`), builds or downloads the Python packages, downloads
and checks the model, fetches and patches the Python sources, adds the missing
pronunciations (`build-lexicon.sh`, in a native virtual environment in
`work/`), prepares `dist/web-model`, and puts everything in `dist/`.

## Testing

```bash
./test.sh
```

Runs the phrases in the table above through Caster with Dragonfly's text engine,
which takes typed phrases, and with the Kaldi engine, which recognizes
`test/wav/`. Both check what Caster heard and the keys it pressed. The test
runner, `test/run.mjs`, also prints timings and Caster's messages to stderr:

```bash
node test/run.mjs dist kaldi test/wav/sauce.wav
```

```bash
node test/run.mjs dist text "numb forty two"
```

`test/make-wavs.sh` regenerates the recordings with espeak-ng.

## Files

| Path | What it is |
|---|---|
| `caster_web.py` | Starts Caster under Pyodide, supplying what a browser lacks |
| `kag-wasm/build.sh` | Builds `libkaldi-dragonfly.so`, dependencies included, at pinned revisions |
| `build-wheels.sh` | Python packages Pyodide doesn't include, and webrtcvad built for it |
| `sources.sh` | Fetches and patches Caster, Dragonfly and KAG's Python code |
| `fetch-model.sh` | Downloads and checks the model |
| `build-lexicon.sh` | Adds pronunciations for Caster's words the lexicon lacks, with native Caster |
| `build-web-model.sh` | Prepares the model files the page loads, with KAG's cache |
| `patches/` | The patches described above |
| `test/` | The test runner, recordings, and the script that makes them |
| `package.json` | Pyodide, for the tests |

## Licences

KAG is AGPL-3.0, and so is its Kaldi fork's `src/dragonfly`. A public demo
that includes it must offer its source, as this repository does. Caster's own
code is LGPL-3.0, Dragonfly LGPL-3.0+, Kaldi Apache-2.0, and the model is
AGPL-3.0 (see its `LICENSE.txt`).
