// Web Worker that runs Caster: Pyodide, with Caster, Dragonfly and
// kaldi-active-grammar (KAG), whose native library is a Pyodide side module.
// Once Caster has started, this thread stays in Dragonfly's recognition loop
// (caster_web.listen), reading the microphone from a SharedArrayBuffer that
// the page's AudioWorklet writes (see mic-worklet.js), so it takes no more
// messages.
//
// Messages from the page:
//   { type: "start", dictation, audio, desk, appRules }
//                                         dictation: a key of DICTATION below;
//                                         audio: the SharedArrayBuffer;
//                                         desk: another, with the window in
//                                         front and the clipboard (see
//                                         apps/desk.mjs); appRules: the names
//                                         of the applications' rules
// Messages to the page:
//   { type: "progress", loaded, total }   bytes downloaded
//   { type: "status", text }              what it's doing
//   { type: "ready" }                     Caster is listening
//   { type: "heard", words }              a recognition (words: null if
//                                         nothing matched)
//   { type: "keys", keys, chords, seq }   keys Caster pressed, as "type 42",
//                                         "key ctrl+c" and so on, and as
//                                         caster_web.key_chords has them
//   { type: "clipboard", text, seq }      Caster set the clipboard. The page
//                                         acknowledges these two, by seq
//   { type: "caster", text }              a message Caster would show in its HUD
//   { type: "log", text }                 Python's output
//   { type: "error", msg }

import { DeskReader } from "./apps/desk.mjs";

// The dictation graphs the page offers, as their files in the model repository.
const DICTATION = {
	"3e-7": "Dictation-pruned-3e-7.fst.br",
	"1e-7": "Dictation-pruned-1e-7.fst.br",
};
const MODEL_TAR = "kaldi_model.tar.br";
const MODEL_DIR = "/model";
const RING_SAMPLES = 16000 * 8; // as in mic-worklet.js
const BLOCK_SAMPLES = 160; // 10 ms, Dragonfly's block

const post = (m) => postMessage(m);
const status = (text) => post({ type: "status", text });

async function sha256Hex(buf) {
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
	return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Downloads files ({ url, size } each), reporting the combined progress, and
// returns them as ArrayBuffers. The sizes come from site.json, since
// Content-Length is the compressed size when a server compresses a file.
async function fetchAll(files) {
	const total = files.reduce((sum, f) => sum + f.size, 0);
	let loaded = 0;
	post({ type: "progress", loaded, total });
	return Promise.all(files.map(async (f) => {
		const res = await fetch(f.url).catch((err) => {
			throw new Error(`Couldn't download ${f.url}: ${err.message}`);
		});
		if (!res.ok) throw new Error(`${f.url}: ${res.status} ${res.statusText}`);
		const reader = res.body.getReader();
		const parts = [];
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			parts.push(value);
			loaded += value.length;
			post({ type: "progress", loaded, total });
		}
		return new Blob(parts).arrayBuffer();
	}));
}

// Hugging Face tells browsers not to cache its files, so the model's files are
// kept in Cache Storage, under their URLs, which are pinned to a commit. Cache
// Storage is missing over plain HTTP (except on localhost) and can fail in
// private windows; then they're downloaded each time.
const MODEL_CACHE = "caster-model";

async function cached(file) {
	try {
		const res = await (await caches.open(MODEL_CACHE)).match(file.url);
		if (!res) return null;
		const buf = await res.arrayBuffer();
		if (await sha256Hex(buf) === file.sha256) return buf;
		await (await caches.open(MODEL_CACHE)).delete(file.url);
	} catch {}
	return null;
}

async function cache(file, buf, keep) {
	try {
		const c = await caches.open(MODEL_CACHE);
		await c.put(file.url, new Response(buf));
		// Drop files that neither this page version nor the other dictation
		// graph uses.
		for (const req of await c.keys()) {
			if (!keep.includes(req.url)) await c.delete(req);
		}
	} catch {}
}

// Decompresses Brotli: with the browser's DecompressionStream where it can
// (Firefox and Safari), otherwise with Google's JavaScript decoder.
async function unbrotli(buf) {
	let stream;
	try {
		stream = new DecompressionStream("brotli");
	} catch {
		const { BrotliDecode } = await import("./brotli-decode.js");
		const out = BrotliDecode(new Int8Array(buf));
		return new Uint8Array(out.buffer, out.byteOffset, out.length);
	}
	return new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(stream)).arrayBuffer());
}

// Unpacks a tar archive (GNU tar's format, as build-hf.sh and build-site.sh
// make them) into the Emscripten filesystem at dir.
function untarInto(FS, bytes, dir) {
	const text = (start, len) => {
		let end = start;
		while (end < start + len && bytes[end] !== 0) end++;
		return new TextDecoder().decode(bytes.subarray(start, end));
	};
	let longName = null;
	let offset = 0;
	while (offset + 512 <= bytes.length && bytes[offset] !== 0) {
		let name = longName ?? text(offset, 100);
		longName = null;
		const prefix = text(offset + 345, 155);
		if (prefix && bytes[offset + 257] === 0x75 && text(offset + 257, 5) === "ustar" && text(offset + 257, 8) !== "ustar  ") {
			name = prefix + "/" + name; // POSIX ustar; GNU tar uses these bytes otherwise
		}
		const size = parseInt(text(offset + 124, 12).trim() || "0", 8);
		const type = String.fromCharCode(bytes[offset + 156] || 48);
		const data = bytes.subarray(offset + 512, offset + 512 + size);
		offset += 512 + Math.ceil(size / 512) * 512;
		if (type === "L") { // GNU tar: the next entry's long name
			longName = new TextDecoder().decode(data).replace(/\0+$/, "");
			continue;
		}
		const path = (dir + "/" + name).replace(/\/(\.\/)+/g, "/").replace(/\/+$/, "");
		if (type === "5") {
			FS.mkdirTree(path);
		} else if (type === "0") {
			FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
			FS.writeFile(path, data);
		}
	}
}

// Reads Dragonfly's next 10 ms block from the ring buffer, waiting up to
// 20 ms for one; undefined (None in Python) if there isn't one yet.
function blockReader(sab) {
	const count = new Int32Array(sab, 0, 1);
	const ring = new Int16Array(sab, 4, RING_SAMPLES);
	let read = Atomics.load(count, 0); // skip what was said before Caster was ready
	return () => {
		let written = Atomics.load(count, 0);
		if (written - read < BLOCK_SAMPLES) {
			Atomics.wait(count, 0, written, 20);
			written = Atomics.load(count, 0);
			if (written - read < BLOCK_SAMPLES) return undefined;
		}
		if (written - read > RING_SAMPLES) read = written - RING_SAMPLES; // fell behind
		const block = new Int16Array(BLOCK_SAMPLES);
		for (let i = 0; i < BLOCK_SAMPLES; i++) block[i] = ring[(read + i) % RING_SAMPLES];
		read += BLOCK_SAMPLES;
		return new Uint8Array(block.buffer);
	};
}

async function start({ dictation, audio, desk, appRules }) {
	status("Downloading…");
	const site = await (await fetch("site.json")).json();
	const graph = site.model.files[DICTATION[dictation]];
	const tar = site.model.files[MODEL_TAR];
	const keep = [tar.url, ...Object.values(DICTATION).map((f) => site.model.files[f].url)];

	// The model's files from the cache, or else downloaded and checked, with
	// the page's own files.
	const model = [];
	for (const f of [tar, graph]) model.push(await cached(f));
	const own = [site.python, ...site.wheels];
	const missing = [tar, graph].filter((f, i) => !model[i]);
	// Pyodide and its packages come from its CDN (site.pyodide.url). The lock
	// file comes from this site: Pyodide checks each package against its
	// checksum there.
	const pyodideReady = import(`${site.pyodide.url}pyodide.mjs`).then(({ loadPyodide }) => loadPyodide({
		indexURL: site.pyodide.url,
		packageBaseUrl: site.pyodide.url,
		lockFileURL: new URL(site.pyodide.lockFile, import.meta.url).href,
		stdout: (text) => post({ type: "log", text }),
		stderr: (text) => post({ type: "log", text }),
	}));
	const downloads = await fetchAll([...own, ...missing]);
	const [pythonTar, ...rest] = downloads;
	const wheels = rest.slice(0, site.wheels.length);
	const fresh = rest.slice(site.wheels.length);
	for (const [i, f] of missing.entries()) {
		if (await sha256Hex(fresh[i]) !== f.sha256) {
			throw new Error(`${f.url} doesn't match its checksum`);
		}
		await cache(f, fresh[i], keep);
		model[[tar, graph].indexOf(f)] = fresh[i];
	}

	status("Loading Python…");
	const py = await pyodideReady;
	await py.loadPackage(site.pyodide.packages, { messageCallback: () => {} });
	const sitePackages = py.runPython("import sysconfig; sysconfig.get_path('purelib')");
	for (const w of wheels) py.unpackArchive(w, "wheel", { extractDir: sitePackages });
	untarInto(py.FS, new Uint8Array(pythonTar), "/python");

	status("Unpacking the speech model…");
	untarInto(py.FS, await unbrotli(model[0]), "/");
	py.FS.rename("/kaldi_model", MODEL_DIR);
	py.FS.writeFile(`${MODEL_DIR}/Dictation.fst`, await unbrotli(model[1]));
	model.length = 0;

	status("Starting Caster…");
	py.globals.set("post_json", (json) => post(JSON.parse(json)));
	py.globals.set("read_block", blockReader(audio));
	const reader = new DeskReader(desk, post);
	py.globals.set("read_desk", () => JSON.stringify(reader.read()));
	py.globals.set("request_json", (json) => reader.request(JSON.parse(json)));
	py.runPython(`
import json, os, sys
os.environ["HOME"] = "/home/caster"
os.makedirs("/home/caster", exist_ok=True)
sys.path.insert(0, "/python")
import caster_web

def send(**message):
    post_json(json.dumps(message))

def on_keys(events):
    chords = caster_web.key_chords(events)
    request_json(json.dumps(dict(type="keys", keys=caster_web.key_names(chords), chords=chords)))

class Desk(caster_web.Desk):
    def foreground(self):
        desk = json.loads(read_desk())
        return (desk["executable"], desk["title"])

    def get_clipboard(self):
        return json.loads(read_desk())["clipboard"]

    def set_clipboard(self, text):
        request_json(json.dumps(dict(type="clipboard", text=text)))

engine = caster_web.start(
    "kaldi",
    on_keys=on_keys,
    on_print=lambda text: send(type="caster", text=text.strip()),
    on_heard=lambda words: send(type="heard", words=words),
    app_rules=json.loads(${JSON.stringify(JSON.stringify(appRules))}), desk=Desk(),
    model_dir=${JSON.stringify(MODEL_DIR)}, tmp_dir=${JSON.stringify(MODEL_DIR + "/cache")},
    lazy_compilation=False)
`);
	post({ type: "ready" });
	py.runPython(`caster_web.listen(engine, lambda: (lambda b: None if b is None else b.to_bytes())(read_block()))`);
}

onmessage = (e) => {
	if (e.data.type === "start") {
		start(e.data).catch((err) => post({ type: "error", msg: String((err && err.stack) || err) }));
	}
};
