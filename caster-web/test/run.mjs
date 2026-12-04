// Runs Caster under Pyodide in Node, with Dragonfly's Kaldi engine on WAV
// files, or with its text engine on phrases:
//
//   node test/run.mjs DIST kaldi FILE.wav...
//   node test/run.mjs DIST text "PHRASE"...
//
// DIST is the output of build.sh. The Kaldi engine uses the model files in
// DIST/web-model, with the dictation graph DIST/dictation/Dictation-pruned-
// $DICTATION.fst (DICTATION defaults to 3e-7) as its Dictation.fst, as the page
// would; DICTATION=full uses the model's own, DIST/model/Dictation.fst. For each input it prints what Caster heard and the keys it pressed,
// as xdotool-style commands:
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
	// /model has links to the model's files, and to the chosen dictation graph.
	// Its directories are made, not linked: KAG's file search doesn't follow
	// links to directories. cache/ is linked, so KAG's cache stays in
	// DIST/web-model.
	// KAG keeps its cache in the model directory: file_cache.json, and
	// cache/ (tmp_dir, below). If they don't exist yet (build-web-model.sh's
	// first start), it would make them in /model, in memory; making them here
	// first puts links to them in /model, so KAG writes them to disk. KAG
	// treats an empty file_cache.json as out of date, and rebuilds it.
	const modelFiles = path.join(dist, "web-model");
	fs.mkdirSync(path.join(modelFiles, "cache"), { recursive: true });
	if (!fs.existsSync(path.join(modelFiles, "file_cache.json"))) {
		fs.writeFileSync(path.join(modelFiles, "file_cache.json"), "{}");
	}
	mount(modelFiles, "/model-files");
	const full = process.env.DICTATION === "full";
	mount(path.join(dist, full ? "model" : "dictation"), "/dictation");
	const link = (src, dst) => {
		py.FS.mkdirTree(dst);
		for (const name of py.FS.readdir(src)) {
			if (name === "." || name === "..") continue;
			const s = `${src}/${name}`;
			if (name !== "cache" && py.FS.isDir(py.FS.stat(s).mode)) link(s, `${dst}/${name}`);
			else py.FS.symlink(s, `${dst}/${name}`);
		}
	};
	link("/model-files", "/model");
	const graph = full ? "/dictation/Dictation.fst" : `/dictation/Dictation-pruned-${process.env.DICTATION || "3e-7"}.fst`;
	py.FS.stat(graph); // throws if it's missing
	py.FS.symlink(graph, "/model/Dictation.fst");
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
options = dict(model_dir="/model", tmp_dir="/model/cache", lazy_compilation=False) if ENGINE == "kaldi" else {}
engine = caster_web.start(ENGINE, on_keys=on_keys, on_print=lambda s: print("  [caster]", s.strip()),
                          on_heard=lambda words: out("heard: " + (" ".join(words) if words else "(nothing)")),
                          **options)
print("caster started with the %s engine in %.1f s" % (ENGINE, time.time() - t))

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
