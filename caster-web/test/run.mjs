// Runs Caster under Pyodide in Node, with Dragonfly's Kaldi engine on WAV
// files, or with its text engine on phrases:
//
//   node test/run.mjs DIST kaldi FILE.wav...
//   node test/run.mjs DIST listen FILE.wav...
//   node test/run.mjs DIST text "PHRASE"...
//
// DIST is the output of build.sh. "kaldi" recognizes each file as one
// utterance (Dragonfly's recognize_wave_file). "listen" plays the files, with
// silence between them, through caster_web.listen(), as the page plays the
// microphone: Dragonfly's voice activity detection finds the utterances.
//
// The Kaldi engine uses the model files in DIST/web-model, with the dictation
// graph DIST/dictation/Dictation-pruned-$DICTATION.fst (DICTATION defaults to
// 3e-7) as its Dictation.fst, as the page would; DICTATION=full uses the
// model's own, DIST/model/Dictation.fst.
//
// It prints what Caster heard and the keys it pressed, as xdotool-style
// commands; for "kaldi" and "text", one pair of lines for each input:
//
//   heard: numb forty two
//   keys: type 42
//
// Caster's own messages and timings go to stderr.
import { loadPyodide } from "pyodide";
import fs from "node:fs";
import path from "node:path";

const [dist, mode, ...inputs] = process.argv.slice(2);
const engine = mode === "text" ? "text" : "kaldi";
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
	// /model has links to the model's files, and to the chosen dictation graph,
	// as the page unpacks them. Its directories are made, not linked: KAG's
	// file search doesn't follow links to directories.
	//
	// KAG keeps its cache in the model directory: file_cache.json, and cache/
	// (tmp_dir, below), which is linked rather than made, so the cache stays in
	// DIST/web-model. If they don't exist yet (build-web-model.sh's first
	// start), KAG would make them in /model, in memory; making them here first
	// puts links to them in /model, so KAG writes them to disk. KAG treats an
	// empty file_cache.json as out of date, and rebuilds it.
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

// For "listen": the files' samples (16 kHz, 16-bit mono, after a 44-byte WAV
// header), with half a second of silence after each, given out in 10 ms
// blocks. Every fifth call has nothing yet, as when audio hasn't arrived.
function audioSource(files) {
	const silence = new Uint8Array(16000);
	const parts = files.flatMap((f) => [new Uint8Array(fs.readFileSync(f).subarray(44)), silence]);
	// A whole number of blocks: Dragonfly's voice activity detection takes
	// only whole ones.
	const pcm = new Uint8Array(Math.ceil(parts.reduce((n, p) => n + p.length, 0) / 320) * 320);
	let at = 0;
	for (const p of parts) {
		pcm.set(p, at);
		at += p.length;
	}
	let offset = 0;
	let calls = 0;
	return () => {
		if (++calls % 5 === 0) return undefined; // None in Python (null would be JsNull)
		const block = pcm.subarray(offset, offset + 320);
		offset += block.length;
		return block; // empty at the end
	};
}

py.globals.set("MODE", mode);
py.globals.set("INPUTS", py.toPy(inputs.map((f) => (engine === "kaldi" ? path.resolve(f) : f))));
py.globals.set("out", (s) => process.stdout.write(s + "\n"));
py.globals.set("read_block", mode === "listen" ? audioSource(inputs) : null);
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

def on_heard(words):
    if MODE == "listen" and keys:  # the keys of the recognition before
        out("keys: " + " | ".join(keys))
        del keys[:]
    out("heard: " + (" ".join(words) if words else "(nothing)"))

t = time.time()
options = dict(model_dir="/model", tmp_dir="/model/cache", lazy_compilation=False) if MODE != "text" else {}
engine = caster_web.start("text" if MODE == "text" else "kaldi", on_keys=on_keys,
                          on_print=lambda s: print("  [caster]", s.strip()), on_heard=on_heard, **options)
print("caster started with the %s engine in %.1f s" % ("text" if MODE == "text" else "kaldi", time.time() - t))

if MODE == "listen":
    t = time.time()
    caster_web.listen(engine, lambda: (lambda b: None if b is None else b.to_bytes())(read_block()))
    out("keys: " + " | ".join(keys))
    print("listened in %.1f s" % (time.time() - t))
for item in (INPUTS if MODE != "listen" else []):
    del keys[:]
    t = time.time()
    if MODE == "kaldi":
        with wave.open(item) as f:
            duration = f.getnframes() / f.getframerate()
        engine.recognize_wave_file(item)
        elapsed = time.time() - t
        print("%s: %.2f s of audio in %.2f s (%.2fx real time)" % (os.path.basename(item), duration, elapsed, elapsed / duration))
    else:
        from dragonfly import MimicFailure
        try:
            engine.mimic(item)
        except MimicFailure:
            pass  # on_heard has said "(nothing)"
        engine.call_timer_callback()
    out("keys: " + " | ".join(keys))
`);
} catch (e) {
	err(String(e.message));
	process.exit(1);
}
