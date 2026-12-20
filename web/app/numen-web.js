// Starts numen, compiled to WebAssembly, on top of the Emscripten build of Vosk.
// Used by worker.js in the browser and by the tests in Node, after loading
// vosk.js, Go's wasm_exec.js and numen-fs.js.
//
// The in-memory filesystem is laid out like a Linux install of numen:
//
//   /usr/share/vosk-models/small-en-us  the model (numen's default path)
//   /etc/numen/phrases                  numen's default phrase files
//   /home/web                           $HOME, so numen keeps its state files
//                                       in ~/.local/state/numen
//   /dev/numen/microphone               audio from the page (16 kHz, 16-bit mono)
//   /dev/numen/dotool                   what numen would type, click and so on
//   /dev/numen/phraselog                the phrases numen recognizes
//   /tmp/numen-pipe                     numen's control pipe, as for numenc

"use strict";

const MODEL_DIR = "/usr/share/vosk-models/small-en-us";
const PIPE = "/tmp/numen-pipe";

// The speech model numen uses by default (see numen/get-model.sh), as
// alphacephei.com publishes it. alphacephei.com doesn't let other sites
// download it, so the page gets it from a copy on Hugging Face, which does.
// The URL is pinned to a commit of that copy, and the download has to match
// the checksum of alphacephei.com's original.
const MODEL = {
	url: "https://huggingface.co/ambind/vosk-model-small-en-us-0.15/resolve/fce51643869da71f41241c10a524f7d5c0fed16e/vosk-model-small-en-us-0.15_c_.zip",
	sha256: "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498",
	size: 41205931,
};

async function sha256Hex(buf) {
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
	return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Throws unless buf is the model.
async function checkModel(buf) {
	if (await sha256Hex(buf) !== MODEL.sha256) {
		throw new Error(`The speech model from ${new URL(MODEL.url).host} doesn't match its checksum`);
	}
}

// Unpacks a zip archive into the Emscripten filesystem at dir. The model's
// files are all in one top-level directory, which is left out.
async function unzipInto(FS, zip, dir) {
	const bytes = new Uint8Array(zip);
	const view = new DataView(zip);
	const text = (start, len) => new TextDecoder().decode(bytes.subarray(start, start + len));

	// The end of central directory record, before a comment of up to 64 KiB.
	let end = bytes.length - 22;
	while (end >= Math.max(0, bytes.length - 22 - 0xffff) && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error("not a zip archive");
	const count = view.getUint16(end + 10, true);
	let cd = view.getUint32(end + 16, true);

	const entries = [];
	for (let i = 0; i < count; i++) {
		if (view.getUint32(cd, true) !== 0x02014b50) throw new Error("bad zip central directory");
		const nameLen = view.getUint16(cd + 28, true);
		entries.push({
			method: view.getUint16(cd + 10, true),
			compressedSize: view.getUint32(cd + 20, true),
			size: view.getUint32(cd + 24, true),
			local: view.getUint32(cd + 42, true),
			name: text(cd + 46, nameLen),
		});
		cd += 46 + nameLen + view.getUint16(cd + 30, true) + view.getUint16(cd + 32, true);
	}

	const top = entries.length && entries[0].name.split("/")[0] + "/";
	const strip = top && entries.every((e) => e.name.startsWith(top)) ? top.length : 0;
	FS.mkdirTree(dir);
	await Promise.all(entries.map(async (e) => {
		const name = e.name.slice(strip).replace(/\/+$/, "");
		if (!name) return;
		const path = dir + "/" + name;
		if (e.name.endsWith("/")) {
			FS.mkdirTree(path);
			return;
		}
		if (view.getUint32(e.local, true) !== 0x04034b50) throw new Error(`${e.name}: bad zip entry`);
		const start = e.local + 30 + view.getUint16(e.local + 26, true) + view.getUint16(e.local + 28, true);
		let data = bytes.subarray(start, start + e.compressedSize);
		if (e.method === 8) {
			const inflated = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
			data = new Uint8Array(await new Response(inflated).arrayBuffer());
		} else if (e.method !== 0) {
			throw new Error(`${e.name}: unsupported zip compression method ${e.method}`);
		}
		if (data.length !== e.size) throw new Error(`${e.name}: wrong size after unzipping`);
		FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
		FS.writeFile(path, data);
	}));
}

// Unpacks an uncompressed tar archive into the Emscripten filesystem at dir.
function untarInto(FS, tar, dir) {
	const bytes = new Uint8Array(tar);
	const text = (start, len) => {
		let end = start;
		while (end < start + len && bytes[end] !== 0) end++;
		return new TextDecoder().decode(bytes.subarray(start, end));
	};
	FS.mkdirTree(dir);
	let offset = 0;
	while (offset + 512 <= bytes.length && bytes[offset] !== 0) {
		const prefix = text(offset + 345, 155);
		let name = text(offset, 100);
		if (prefix) name = prefix + "/" + name;
		const size = parseInt(text(offset + 124, 12).trim() || "0", 8);
		const type = String.fromCharCode(bytes[offset + 156] || 48);
		const path = (dir + "/" + name).replace(/\/(\.\/)+/g, "/").replace(/\/+$/, "");
		offset += 512;
		if (type === "5") {
			FS.mkdirTree(path);
		} else if (type === "0") {
			FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
			FS.writeFile(path, bytes.subarray(offset, offset + size));
		}
		offset += Math.ceil(size / 512) * 512;
	}
}

// Starts numen and returns an object for talking to it.
//
// files: { voskWasm, numenWasm, modelZip, phrasesTar } as ArrayBuffers, and
// optionally extra: { "/path": ArrayBuffer or string } for more files.
// args: numen's command-line arguments; by default it listens to the
// microphone device and uses the default phrase files.
// on: { phrase(text), action(line), log(line), listening(), exit(code) }
async function startNumen({ createVosk, Go, createNumenFS, files, args, on }) {
	const vosk = await createVosk({
		wasmBinary: files.voskWasm,
		print: on.log,
		printErr: on.log,
	});
	const FS = vosk.FS;
	await unzipInto(FS, files.modelZip, MODEL_DIR);
	untarInto(FS, files.phrasesTar, "/etc/numen/phrases");
	for (const dir of ["/home/web", "/tmp", "/dev/numen"]) FS.mkdirTree(dir);
	for (const [path, data] of Object.entries(files.extra || {})) {
		FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
		FS.writeFile(path, typeof data === "string" ? data : new Uint8Array(data));
	}

	const fs = createNumenFS(FS, { stdout: on.log, stderr: on.log });
	const microphone = fs.addSource("/dev/numen/microphone");
	microphone.onFirstRead = () => on.listening && on.listening();
	// dotool ignores blank lines, which numen writes after some commands.
	fs.addLineSink("/dev/numen/dotool", (line) => line.trim() && on.action(line));
	fs.addLineSink("/dev/numen/phraselog", on.phrase);

	// The Go runtime finds the filesystem as the global fs, and the browser
	// build of the Vosk binding (web/vosk-go) finds Vosk as voskModule.
	globalThis.fs = fs;
	globalThis.voskModule = vosk;

	const go = new Go();
	go.argv = ["numen", ...(args || [
		"--audio=/dev/numen/microphone",
		"--phraselog=/dev/numen/phraselog",
	])];
	go.env = { HOME: "/home/web", NUMEN_PIPE: PIPE };
	let exitCode = null;
	go.exit = (code) => {
		exitCode = code;
		// Timers the Go program left pending would otherwise fire after it
		// exited, and wasm_exec.js throws when they do.
		for (const id of go._scheduledTimeouts.values()) clearTimeout(id);
		go._scheduledTimeouts.clear();
	};
	const { instance } = await WebAssembly.instantiate(files.numenWasm, go.importObject);
	const done = go.run(instance).then(() => {
		if (on.exit) on.exit(exitCode || 0);
		return exitCode || 0;
	});

	return {
		FS,
		done,
		// 16 kHz, 16-bit little-endian mono PCM.
		audio(bytes) { microphone.push(new Uint8Array(bytes)); },
		endAudio() { microphone.end(); },
		// Like numenc: runs actions, for example "load /path/to/file.phrases".
		command(text) { return fs.writeFifo(PIPE, text.endsWith("\n") ? text : text + "\n"); },
	};
}

if (typeof module !== "undefined") {
	module.exports = { startNumen, untarInto, unzipInto, MODEL, checkModel };
}
