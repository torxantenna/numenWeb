# Caster in WebAssembly: proof of concept

Can [Caster](https://github.com/dictation-toolbox/Caster) run in a web page, as
Numen does in `../web`? This directory shows that it can. It runs Caster,
[Dragonfly](https://github.com/dictation-toolbox/dragonfly) and Dragonfly's
Kaldi speech recognition engine,
[kaldi-active-grammar](https://github.com/daanzu/kaldi-active-grammar) (KAG),
under [Pyodide](https://pyodide.org) (CPython compiled to WebAssembly), in a
web page that listens to the microphone (`app/`, built into `dist/site`), and
in Node for the tests.

The page is published at <https://torxantenna.github.io/numenWeb/>.

Caster isn't really Windows-only. Its CI tests it on Linux and macOS, and on
Linux it uses Dragonfly's Kaldi engine. What is Windows-specific is the Dragon
and Windows Speech Recognition engines, keyboard and mouse output, window
management, AutoHotkey helpers and some application rules. As in Numen's web
demo, a page shows the keys instead of pressing them. It also presses them in an
imitation of the application in front (or, for VS Code, the real one), so Caster's rules for that application
can be tried: so far Chrome, Git Bash and VS Code (see [APPS.md](APPS.md) for which commands work, and
which applications come next).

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
"sauce" alone. That isn't speaker adaptation, which Dragonfly doesn't carry
between utterances by default (`save_adaptation_state`), nor a change in which
rules are active, which is the same each time. The likeliest cause is KAG's decoding graph, which is expanded
lazily and kept between utterances, but I haven't confirmed it. Synthesized
speech is a hard case for a model trained on people.

On a 4-core cloud machine, in Node 22:

| | WebAssembly | Native |
|---|---|---|
| Recognition | 0.40–0.56× real time | about 0.3× real time |
| Starting the engine and Caster, with KAG's cache | 6–7.5 s | |
| Memory | 540–700 MB with the pruned dictation graphs, 1.1 GB with the model's own | |

The WebAssembly build uses one thread and no SIMD.

## How it works

```
A Web Worker (or Node)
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
  for its microphone class, so a stand-in module satisfies the import.
  `caster_web.listen()` runs Dragonfly's own voice activity detection
  (`VADAudio.vad_collector`, with WebRTC's detector) and recognition loop, with
  the engine's settings, on 10 ms blocks of audio from the page.
- **Threads.** Pyodide has none. KAG compiles grammars on a thread pool, which
  here runs its tasks one after another. The Kaldi engine already runs
  Dragonfly's timers from its recognition loop; the text engine uses a thread,
  so here it does the same as the Kaldi engine.
- **Other processes.** Caster starts its HUD, a separate Qt program it talks
  to over XML-RPC. Here Caster's messages go to a handler instead, and the page
  shows them.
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

- **Windows and the clipboard.** Where Dragonfly doesn't know the platform, it
  uses a stand-in for the window in front, with no title or executable, and has
  no clipboard. `caster_web.start()` takes a "desk" that supplies both (see
  below).

- **Commands that say commands.** Caster's "get bug fix commit" says "get
  commit" itself, with Dragonfly's Mimic, which unloads and reloads the grammar
  of the recognition observers (here, the page's) in the middle of a phrase. The
  Kaldi engine puts off both until the phrase ends, and then the unloading
  destroyed the new copy, so the next phrase stopped the recognition loop. The
  patch makes it destroy the old one.

### Imitation applications

Caster's rules for an application are active only while its window is in front,
and most aren't enabled by default. `caster_web.start(app_rules=...)` enables
some, by adding them to the rules Caster enables when it has no settings yet.
Dragonfly asks which window is in front at the start of each utterance, so the
page can change it at any time by changing the answer: "new tab" is a command
only while Chrome is in front.

The applications are in `app/apps/`:

```
apps.json        the applications: Caster's rules for each, and its executable
desktop.mjs      which one is in front, and the clipboard
desk.mjs         shows those to the worker, through a SharedArrayBuffer
textfield.mjs    a text field: caret, selection and editing keys
coverage.json    which commands work, written by test/coverage.mjs
chrome/
├── model.mjs    windows, tabs and so on, and what each key does to them
├── sites.mjs    the made-up pages it shows; nothing comes from the network
├── view.mjs     draws the model, and passes it clicks and typing
└── style.css
gitbash/
├── model.mjs      turns keys into what a terminal sends, and follows the title
├── view.mjs       the terminal (xterm.js), and starting the machine
├── vm.mjs         the machine that bash and git run in
├── vm-worker.mjs  runs it in a worker
└── style.css
vscode/
├── frame.html   VS Code itself, in a frame
├── frame.js     loads it, with its settings and what a browser lacks
├── preview/     what it shows instead of previews
├── files/       a VS Code extension with the sample project, kept in memory
├── keys.mjs     presses Caster's keys in the frame
├── model.mjs    the window's title, and the keys that wait until it has loaded
├── view.mjs     loads the frame
└── style.css
```

A model has no DOM, so the tests run it in Node with Caster. It imitates the
real application's shortcuts, not Caster's intentions: Caster's "duplicate tab"
presses alt+c to copy the address, which does nothing in Chrome, so it doesn't
work in the imitation either.

Git Bash's window is an imitation, but the bash and git in it are real. They run
on a small 32-bit Linux, in a PC that [v86](https://github.com/copy/v86)
emulates in WebAssembly. `vm/build-vm.sh` makes it from Alpine Linux's packages
with a sample project (`vm/seed.sh`), starts it in Node, and saves its state, so
the page needn't start it. The project has a changed file and a new one, a branch
that merges cleanly (`feature`) and one that conflicts (`experiment`), and a
remote in another directory with a commit to pull. The machine has no network.
It has two serial ports: one is bash's terminal, and the other a shell that sets
the clock and starts bash, and that the tests ask what a command did.

| | |
|---|---|
| Download, when Git Bash is first brought to the front | 11.3 MB (the state is 10.9 MB, and is kept in Cache Storage) |
| Until bash's prompt, from a local server | 1.3 s in Chromium |
| Memory | about 250 MB, besides Caster's |
| `git status` | about 0.1 s |

Most of Caster's Git Bash commands type something and leave Return to you: say
"shock".

VS Code isn't an imitation: it's version 1.91.1, built from its open-source code
(MIT licence) to run in a browser, as the npm package
[vscode-web](https://www.npmjs.com/package/vscode-web). It isn't Microsoft's
product, which adds its marketplace and more. It runs in a frame, without a
server:

- The page loads it from npm's copy on jsDelivr, as it does Pyodide. Two small
  files have to come from this site: the page VS Code starts its extensions from,
  since jsDelivr serves HTML as plain text, and the worker that page starts.
  `build-site.sh` writes them to `vscode/`, with `base.js`, which has VS Code's
  address. It also checks that jsDelivr's files are the npm package's. The browser
  checks the main program's against their SHA-384, but can't check those that VS
  Code loads later, such as its workers and extensions: that's trusting jsDelivr.
  The tests of its commands use the npm package in `node_modules`.
- `frame.js` makes it believe it's on Windows, with a US keyboard, since those are
  the shortcuts Caster presses, whatever the visitor's computer is. It keeps VS
  Code's state in memory, so "Start again" does just that.
- Browsers act only on real keys. So `keys.mjs` sends VS Code the events a
  keyboard would, and does what it leaves to the browser: typing, editing its text
  boxes, and the clipboard, which is the page's own. VS Code needs a moment after
  some keys, so they're pressed one after another, with 40 ms for each command.
- The sample project has two files that use each other, one with mistakes in it,
  and one in Markdown. JavaScript's language support works, so "go to definition"
  does too. There's no terminal, debugger or marketplace, and no Markdown
  previews, as VS Code wants a web address of their own for them.

| | |
|---|---|
| Download, when VS Code is first brought to the front | 5.8 MB from jsDelivr, with Brotli |
| Until it's ready | 2.5 to 3 s in Chromium, on a fast connection |
| Memory | about 510 MB, besides Caster's |

The worker can't take messages while it listens (see "The page"), so the page
writes the window in front and the clipboard to a SharedArrayBuffer. Some
commands press ctrl+c and then read the clipboard, as "google that" does. So
the worker waits, for up to a second, until the page has dealt with each batch
of keys.

To add an application:

1. Add it to `apps.json`, and write its model and view. Add them to `MODELS` in
   `desktop.mjs` and `VIEWS` in `index.html`, and its style sheet to
   `index.html`.
2. Write `test/apps/ID.mjs`: for each of its commands, what to say and what it
   should do, or why it isn't covered.
3. Run `node test/coverage.mjs dist`, which says each phrase to Caster, checks
   the result, and writes `coverage.json` and `APPS.md`. It fails if a command
   is missing from `test/apps/ID.mjs`, so an update of Caster can't add one
   unnoticed. VS Code's checks need a browser, so they press the keys that Caster
   gave in headless Chromium, in a new VS Code for each, several at a time. That
   takes about two minutes.

Words the published model lacks can't be heard until it's built and uploaded
again. KAG ignores the phrases that have them, and the rest work. `coverage.mjs`
looks up every word of the applications' commands in the model's lexicon, if the
model has been built (`dist/web-model`), and keeps the missing ones in
`test/apps/unsayable.json` and in APPS.md's
[Words for the next model](APPS.md#words-for-the-next-model). To add them:

1. Run `./build.sh`: `build-lexicon.sh` enables the applications' rules, so it
   gives their words pronunciations.
2. Upload `dist/hf` to Hugging Face (`build-hf.sh` says how), and set `HF_COMMIT`
   in `build-site.sh` to the new commit.
3. Run `node test/coverage.mjs dist`, which should then find none missing.

A rule that isn't in the model's cache is compiled when the page starts; for
Chrome's that took about 0.1 s in a native test. VS Code's two are bigger, as one
of them is merged into Caster's main grammar: with them, starting takes 14.8 s
instead of 11.7 s in Node, and memory is 771 MB instead of 758 MB. Recognition
takes as long as before.

### The model

The model is `kaldi_model_daanzu_20211030-smalllm`, the smallest of the
English models David Zurow (daanzu), KAG's author, released for it. Native
Caster with the Kaldi engine uses it, or a bigger one.

`build-web-model.sh` puts the model files that the page would load, and the
tests use, in `dist/web-model`, without the dictation graph (see below):

- **Only the files KAG reads**, and the model's `LICENSE.txt` and
  `AUTHORS.txt`. KAG keeps "base" copies of its lexicon tables, to rebuild the
  lexicon from when `user_lexicon.txt` changes. That doesn't happen in the
  browser, so they're left out (but `words.base.txt`, which KAG also reads at
  start-up). So are `G.fst`, the language model the dictation graph was built
  from, and the `g2p/` data.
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
  needn't. The entries depend on files' names and contents, not their paths,
  and not on the dictation graph. Starting then compiles nothing, and running
  changes nothing.

`dist/web-model` is 135 MB, or 79 MB as a tar compressed with Brotli. The
acoustic model is most of that.

### Dictation

Caster's rules have slots for free text, as in "say …", which types what
follows. KAG recognizes those with the model's dictation graph,
`Dictation.fst`: 679 MB, or 237 MB with gzip, too much to download on each
visit. Commands don't use it; they're compiled from the lexicon, which stays
whole. daanzu compiled it from the model's language model, `G.fst`, a trigram
model of 136,396 words, and `build-dictation.sh` compiles smaller ones the
same way, with KAG, from pruned copies of it, in `dist/dictation`:

1. **Renormalized.** OpenGrm NGram's pruning needs a normalized model, and
   `G.fst` isn't one: its unigram probabilities add up to 0.835, and about 1%
   of its states fall short too. `tools/ngramrenorm.py` recomputes each
   back-off weight so that its state's probabilities add up to 1, and scales
   the unigrams, as SRILM's `-renorm` does; no n-gram's probability changes
   otherwise. It also gives the start of a sentence a back-off with
   probability e⁻⁹⁹, as OpenGrm needs every state but the unigram state to
   back off; in `G.fst`, a sentence can only start with a word that follows
   `<s>` in it. Compiled without pruning, the renormalized model changed one
   recognition in 100 in a native test.
2. **Pruned** with OpenGrm's `ngramshrink`, by relative entropy, with
   threshold θ. Every word stays; the least informative bigrams and trigrams
   go.

| Dictation graph | Bigrams | Trigrams | Size | With Brotli | Word error rate, ryan | Word error rate, lessac | Memory |
|---|---|---|---|---|---|---|---|
| The model's own (`Dictation.fst`) | 4,275,332 | 3,906,726 | 679 MB | (237 MB with gzip) | 3.2% | 1.0% | 1,130 MB |
| Pruned, θ = 1e-7 | 1,747,072 | 673,263 | 244 MB | 54 MB | 3.2% | 2.9% | 700 MB |
| Pruned, θ = 3e-7 | 737,137 | 223,521 | 114 MB | 24 MB | 6.1% | 4.9% | 540 MB |

Every graph has the same 136,396 words. Memory is the WebAssembly heap after
starting Caster.

The word error rates are from `test/dictation.sh`, in WebAssembly: 50 everyday
sentences after "say", synthesized with two Piper voices. Synthesized speech
is cleaner than a person at a microphone, so expect higher error rates in use;
what they show is how the graphs compare. The page will let the user choose
one of the pruned graphs, and should say that dictation isn't quite native
Caster's.

### Hugging Face

The page downloads the model from a Hugging Face model repository,
[torxantenna/kaldi_model_daanzu_20211030-smalllm-caster-web](https://huggingface.co/torxantenna/kaldi_model_daanzu_20211030-smalllm-caster-web),
as Numen's demo downloads its model from one: the files are too big for GitHub
Pages, whose sites can serve 100 GB a month. Its commit `b82815fc` holds the
files built at this repository's commit `fc962f93`. `build-hf.sh` puts what to
upload in `dist/hf`:

| Path | |
|---|---|
| `README.md` | The model card (`huggingface/README.md`): where each file comes from, and the licences |
| `kaldi_model_daanzu_20211030-smalllm.zip` | daanzu's release, unchanged (415 MB) |
| `browser/kaldi_model.tar.br` | `dist/web-model`, unpacking to `kaldi_model/` (79 MB) |
| `browser/Dictation-pruned-3e-7.fst.br` | A pruned dictation graph (24 MB) |
| `browser/Dictation-pruned-1e-7.fst.br` | A less pruned one (54 MB) |
| `SHA256SUMS` | Checksums |

`browser/`'s files are compressed with Brotli, at its highest quality: the
dictation graphs are a third smaller than with gzip, and the tar 5%. Hugging
Face serves files as they are, so the page decompresses them itself: with
`DecompressionStream("brotli")` where the browser supports it (Firefox 147 and
Safari 18.4 do; Chrome and Edge don't yet), and otherwise with Google's
JavaScript Brotli decoder (`js/decode.js` in google/brotli, MIT licensed),
which unpacks the 114 MB graph in about 1.3 s in Node, as fast as native
gunzip. They're reproducible, so the same build gives the same checksums. A
visitor downloads `kaldi_model.tar.br` and one graph: about 104 or 133 MB.

### Patches

All small, and all likely to be wanted upstream:

- **Caster** (`caster-errno-enoent.patch`): compares error numbers with
  `errno.ENOENT` instead of 2, its value on Linux and Windows. In Emscripten
  it's 44, so Caster didn't create its settings files on first run.
- **Dragonfly** (`dragonfly-web.patch`): adds the web keyboard, and uses its
  pyperclip clipboard, whose functions the page supplies. Its Kaldi engine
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

### The page

`build-site.sh` builds it into `dist/site`, a static site for any web server,
from `app/`:

```
index.html          the page: a choice of dictation graph, "Start listening",
                    the application in front, what Caster heard and the keys
                    it pressed, its messages
├── apps/           the imitation applications (above)
├── mic-worklet.js  AudioWorklet: the microphone, resampled to 16 kHz 16-bit
│                   mono (Numen's resampler), written to a ring buffer in a
│                   SharedArrayBuffer
└── worker.mjs      Web Worker: Pyodide, Caster, and Dragonfly's recognition
                    loop, reading the ring buffer
```

The worker:

1. Downloads, with one progress bar, `python.tar` (Caster, Dragonfly, KAG and
   its library, and `caster_web.py`), the other Python packages
   (`wheels/`), and the model's tar and the chosen dictation graph from Hugging
   Face, pinned to a commit. `site.json` has their sizes, and the model files'
   SHA-256 checksums, from Hugging Face's API; a model file that doesn't match
   is refused. Meanwhile it loads Pyodide, at the version the tests use, and
   the packages it provides, from Pyodide's CDN, jsDelivr, with Pyodide's lock
   file from the page's own site: Pyodide checks each package against its
   SHA-256 there (with the fetch's `integrity` option), so the CDN can't change
   them unnoticed. (A copy of the lock file with numpy's checksum changed makes
   the page stop with an error.) Pyodide itself, its WebAssembly and
   JavaScript and the standard library, isn't checked in the browser: that's
   trusting jsDelivr, as most pages that use Pyodide do. `build-site.sh` checks
   that jsDelivr's files are the npm package's, and that the packages there
   match the lock file.
2. Keeps the model files in Cache Storage, under their pinned URLs: Hugging
   Face tells browsers not to cache them. A return visit downloads only the
   page's own files, which the browser caches as usual.
3. Decompresses the model files (Brotli, as above), unpacks them into
   `/model`, with the chosen graph as `Dictation.fst`, and starts Caster
   (`caster_web.start`).
4. Runs `caster_web.listen()`, which doesn't return: Dragonfly's recognition
   loop keeps the worker's thread, so the worker can't take messages any more.
   It reads the microphone from the ring buffer instead, waiting for a block
   with `Atomics.wait` (up to 20 ms, so the loop runs Dragonfly's timers), and
   posts what Caster hears, the keys it presses and its messages to the page.

A SharedArrayBuffer needs the page to be cross-origin isolated: served with
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. A server that can send those
headers should. GitHub Pages can't, so the page includes
[coi-serviceworker](https://github.com/gzuidhof/coi-serviceworker) (MIT), a
service worker that adds them; it reloads the page once on a first visit.
Hugging Face's responses allow cross-origin use, as these headers require.

In headless Chromium, the page starts listening about 20 s after "Start
listening", with the files served locally, and recognizes the test recordings
as in Node. Chromium's fake microphone plays them into a 48 kHz audio context,
which the page resamples, so the audio isn't quite the files', and the two
borderline recordings (above) are heard one way or the other from run to run.

### Hosting

`.github/workflows/caster-web-pages.yml` builds the page (`./build.sh site`) on
each push to `main` that changes `caster-web/`, and publishes it with GitHub
Pages, at the root of this repository's Pages site,
<https://torxantenna.github.io/numenWeb/>. The repository is public, so
GitHub's standard runners are free, and a job may run for up to 6 hours. The
slow part, KAG's library, took 15 minutes on the runner, from scratch. It and
the Python wheels are kept in the Actions cache, with the imitation Git Bash's
machine, keyed on the files they're built from, so a run takes a few minutes unless those change or GitHub has
evicted the cache (it drops entries unused for 7 days).

A first visit downloads about 3.4 MB (gzipped) from GitHub Pages: the page,
`python.tar` (3.1 MB) and the wheels. Pyodide (11 MB) comes from jsDelivr and
the model from Hugging Face. Pages has a soft limit of 100 GB a month, about
29,000 first visits; return visits cost little, since the browser keeps the
files and checks them with the server, and the model is in Cache Storage. Git
Bash is another 11.3 MB for those who try it, so about 8,800 of them would reach
the limit alone. If that's ever close, its state could move to Hugging Face. VS
Code comes from jsDelivr.

Some of the published files differ from a local build. KAG's library records
the directory it was built in, in Kaldi's assertions, and the runner's is a
different one. The webrtcvad wheel's zip records when it was made; the files
in it are the same. The imitation Git Bash's machine has the versions Alpine had
when it was built, listed in `vm/packages.txt`.
`test/test-browser.mjs`, given the page's URL, tests the published page as a
visitor gets it, with the model from Hugging Face and coi-serviceworker:

```bash
node test/test-browser.mjs https://torxantenna.github.io/numenWeb/ test/wav/numb-forty-two.wav test/wav/sauce.wav
```

Pages has to be set to publish from GitHub Actions once, in the repository's
settings (Settings, Pages, Source: GitHub Actions).

## What's left
- **Real microphones and browsers.** It has only run in headless Chromium,
  with a WAV file as the microphone. Firefox and Safari would decompress with
  `DecompressionStream` instead of Google's decoder. Phones may not have the
  memory (the worker uses about 550–700 MB, besides the downloads).
- **Things to say.** The page lists a few commands, checked with the text
  engine. The full list could be made from Caster's grammars at build time.
- **More applications.** [APPS.md](APPS.md) has the ones to imitate next.
- **The mouse.** Dragonfly has no mouse here, so commands that click, such as
  "new tab that", fail.

## Building

You need git, make, cmake, autoconf, automake, libtool, python3, gcc, curl,
unzip, brotli, Node, and Python 3.14 (or uv, which installs it) for
pyodide-build.
`kag-wasm/build.sh` installs Emscripten 5.0.3, the version Pyodide 314.0.8 is
built with, unless it's already on your `PATH`.

```bash
./build.sh
```

This builds `libkaldi-dragonfly.so` the first time (most of an hour on four
cores, in `kag-wasm/work`), builds or downloads the Python packages, downloads
and checks the model, fetches and patches the Python sources, adds the missing
pronunciations (`build-lexicon.sh`, in a native virtual environment in
`work/`), builds OpenGrm NGram natively and the pruned dictation graphs
(`build-dictation.sh`, about 10 minutes a graph), builds the imitation Git
Bash's machine (`vm/build-vm.sh`, about two minutes), prepares `dist/web-model`,
and puts everything in `dist/`. Then:

```bash
./build-hf.sh dist
```

writes the files for Hugging Face to `dist/hf`, and

```bash
./build-site.sh
```

builds the page into `dist/site`. To try it, serve `dist/site` with the
headers above, or over plain HTTP on `localhost`, where coi-serviceworker adds
them. `./build.sh site` builds just what the page needs, then the page,
without the model, which the page downloads from Hugging Face.

## Testing

```bash
./test.sh
```

Checks the commands of the imitation applications (`test/coverage.mjs`, above),
and runs the phrases in the table above through Caster with Dragonfly's text engine,
which takes typed phrases, and with the Kaldi engine, which recognizes
`test/wav/`: once with each dictation graph, once as one stream through
`caster_web.listen()`, and, if `dist/site` and `dist/hf` are built, through the
page in headless Chromium (`test/test-browser.mjs`), which also checks that a
reload takes the model from the cache. Each checks what Caster heard and the
keys it pressed. The test runner, `test/run.mjs`, also prints timings and
Caster's messages to stderr; `DICTATION` chooses the graph (a θ, or `full` for
the model's own), and `APP=chrome`, `APP=gitbash` or `APP=vscode` puts that application in front:

```bash
node test/run.mjs dist kaldi test/wav/sauce.wav
```

```bash
node test/run.mjs dist text "numb forty two"
```

`test/make-wavs.sh` regenerates the recordings with espeak-ng.

```bash
test/dictation.sh 3e-7 1e-7 full
```

measures dictation accuracy with each graph, as in the table above. It needs
Python for Piper, and makes its audio in `work/dictation-test`.

## Files

| Path | What it is |
|---|---|
| `app/` | The page, its worker and its AudioWorklet |
| `app/apps/` | The imitation applications, and VS Code |
| `vm/` | Builds the machine that the imitation Git Bash runs in |
| `APPS.md` | Which applications there are, and which of their commands work |
| `caster_web.py` | Starts Caster under Pyodide, supplying what a browser lacks, and listens |
| `kag-wasm/build.sh` | Builds `libkaldi-dragonfly.so`, dependencies included, at pinned revisions |
| `build-wheels.sh` | Python packages Pyodide doesn't include, and webrtcvad built for it |
| `sources.sh` | Fetches and patches Caster, Dragonfly and KAG's Python code |
| `fetch-model.sh` | Downloads and checks the model |
| `build-lexicon.sh` | Adds pronunciations for Caster's words the lexicon lacks, with native Caster |
| `build-dictation.sh` | Builds smaller dictation graphs from the model's language model |
| `build-web-model.sh` | Prepares the model files the page loads, with KAG's cache |
| `build-hf.sh` | Writes the files for Hugging Face |
| `build-site.sh` | Builds the page into `dist/site` |
| `../.github/workflows/caster-web-pages.yml` | Builds the page and publishes it with GitHub Pages |
| `huggingface/README.md` | The model card |
| `tools/` | Renormalizing the language model, and compiling a dictation graph |
| `patches/` | The patches described above |
| `test/` | The test runners (Node and Chromium), recordings and the script that makes them, the checks of the applications' commands (`apps/`, `coverage.mjs`), and the dictation test |
| `package.json` | Pyodide, coi-serviceworker, v86 and xterm.js |

## Licences

KAG is AGPL-3.0, and so is its Kaldi fork's `src/dragonfly`. A public demo
that includes it must offer its source, as this repository does. Caster's own
code is LGPL-3.0, Dragonfly LGPL-3.0+, Kaldi Apache-2.0, and the model is
AGPL-3.0 (see its `LICENSE.txt`).

v86 is BSD-2-Clause, and xterm.js and vscode-web MIT; the site has their licences.
v86's machine starts with SeaBIOS (LGPL-3.0) and its VGA BIOS, whose source is at
<https://www.seabios.org/>. The Linux kernel, git and busybox in it are GPL-2.0,
and bash, grep and readline GPL-3.0. They're Alpine Linux's builds, unchanged,
in the versions that `vm/packages.txt` on the site lists; Alpine has the recipes,
patches and links to the sources, at
<https://github.com/alpinelinux/aports/tree/3.25-stable>.
