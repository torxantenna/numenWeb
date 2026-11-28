// Starts the Numen proof of concept: the Emscripten build of Vosk (vosk.js and
// vosk.wasm) plus Numen's Go code compiled to WebAssembly (numen-poc.wasm).
//
// It works as a classic script, so a Web Worker can load it with importScripts
// after vosk.js and Go's wasm_exec.js, and in Node with require().

"use strict";

// Unpacks an uncompressed tar archive into the Emscripten filesystem at `dir`.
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
		const path = (dir + "/" + name).replace(/\/\.?\//g, "/").replace(/\/+$/, "");
		offset += 512;
		if (type === "5") {
			FS.mkdirTree(path);
		} else if (type === "0" || type === "\0") {
			FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
			FS.writeFile(path, bytes.subarray(offset, offset + size));
		}
		offset += Math.ceil(size / 512) * 512;
	}
}

// files: { voskWasm, modelTar, goWasm, phrases, audio } as ArrayBuffers
// (phrases as a string). emit(phrase, action) is called for each command.
async function startNumenPoc(createVosk, Go, files, emit, log = () => {}) {
	let t = Date.now();
	const elapsed = () => {
		const ms = Date.now() - t;
		t = Date.now();
		return ms + " ms";
	};

	const vosk = await createVosk({
		wasmBinary: files.voskWasm,
		print: log,
		printErr: log,
	});
	log("vosk.wasm instantiated: " + elapsed());

	untarInto(vosk.FS, files.modelTar, "/model");
	log("model unpacked into the in-memory filesystem: " + elapsed());

	// The Go stand-in for the Vosk binding finds the module through this global,
	// and the PoC's main reads its input from numenPoc.
	globalThis.voskModule = vosk;
	globalThis.numenPoc = {
		model: "/model",
		phrases: files.phrases,
		audio: new Uint8Array(files.audio),
		emit,
	};

	const go = new Go();
	const { instance } = await WebAssembly.instantiate(files.goWasm, go.importObject);
	await go.run(instance);
	log("recognition finished: " + elapsed());
}

if (typeof module !== "undefined") {
	module.exports = { startNumenPoc, untarInto };
}
