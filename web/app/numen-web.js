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
// files: { voskWasm, numenWasm, modelTar, phrasesTar } as ArrayBuffers, and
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
	untarInto(FS, files.modelTar, MODEL_DIR);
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
	module.exports = { startNumen, untarInto };
}
