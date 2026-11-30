// Runs Caster under Pyodide in Node, with Dragonfly's Kaldi engine on WAV
// files, or with its text engine on phrases:
//
//   node test/run.mjs DIST kaldi FILE.wav...
//   node test/run.mjs DIST text "PHRASE"...
//
// DIST is the output of build.sh. For each input it prints what Caster heard
// and the keys it pressed, as xdotool-style commands:
//
//   heard: numb forty two
//   keys: type 42
//
// Caster's own messages and timings go to stderr.
import { loadPyodide } from "pyodide";
import fs from "node:fs";
import path from "node:path";

const [dist, engine, ...inputs] = process.argv.slice(2);
const err = (s) => process.stderr.write(s + "\n");
const t0 = Date.now();
const py = await loadPyodide({ stdout: err, stderr: err });
const mount = (host, at) => {
	py.FS.mkdirTree(at);
	py.FS.mount(py.FS.filesystems.NODEFS, { root: fs.realpathSync(host) }, at);
};
mount(path.join(dist, "python"), "/python");
mount(path.join(dist, "wheels"), "/wheels");
if (engine === "kaldi") {
	mount(path.join(dist, "model"), "/model");
	for (const dir of new Set(inputs.map((f) => path.dirname(path.resolve(f))))) mount(dir, dir);
}
await py.loadPackage(["micropip", "cffi", "numpy", "six", "packaging", "regex", "future", "setuptools"],
	{ messageCallback: () => {} });
await py.runPythonAsync(`
import micropip, os
await micropip.install(["emfs:/wheels/" + w for w in os.listdir("/wheels")], deps=False)
`);
err(`pyodide ready in ${Date.now() - t0} ms`);

py.globals.set("ENGINE", engine);
py.globals.set("INPUTS", py.toPy(inputs.map((f) => (engine === "kaldi" ? path.resolve(f) : f))));
py.globals.set("out", (s) => process.stdout.write(s + "\n"));
try {
	await py.runPythonAsync(`
import os, sys, time, logging, wave
os.environ["HOME"] = "/home/caster"
os.makedirs("/home/caster", exist_ok=True)
sys.path.insert(0, "/python")
logging.basicConfig(level=logging.ERROR)
import caster_web

keys = []
def on_keys(events):
    keys.extend(caster_web.key_names(events))

t = time.time()
options = dict(model_dir="/model", tmp_dir="/tmp/kaldi", lazy_compilation=False) if ENGINE == "kaldi" else {}
engine = caster_web.start(ENGINE, on_keys=on_keys, on_print=lambda s: print("  [caster]", s.strip()), **options)
print("caster started with the %s engine in %.1f s" % (ENGINE, time.time() - t))

from dragonfly import RecognitionObserver
class Observer(RecognitionObserver):
    def on_recognition(self, words, results=None): out("heard: " + " ".join(words))
    def on_failure(self, results=None): out("heard: (nothing)")
Observer().register()

for item in INPUTS:
    del keys[:]
    t = time.time()
    if ENGINE == "kaldi":
        with wave.open(item) as f:
            duration = f.getnframes() / f.getframerate()
        engine.recognize_wave_file(item)
        elapsed = time.time() - t
        print("%s: %.2f s of audio in %.2f s (%.2fx real time)" % (os.path.basename(item), duration, elapsed, elapsed / duration))
    else:
        engine.mimic(item)
        engine.call_timer_callback()
    out("keys: " + " | ".join(keys))
`);
} catch (e) {
	err(String(e.message));
	process.exit(1);
}
