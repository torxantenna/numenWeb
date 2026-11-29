// Runs numen's WebAssembly build in Node on a recording, the way
// numen/test/test.sh runs the native build:
//
//	node run-node.js DIST [PHRASES [AUDIO]]
//
// DIST holds the build output. PHRASES and AUDIO default to numen's test.phrases
// and test.wav. Prints each phrase numen recognizes (from --phraselog) on
// stdout, and numen's other output and actions on stderr.

"use strict";

const fs = require("fs");
const path = require("path");

const dist = path.resolve(process.argv[2] || "dist");
const testDir = path.join(__dirname, "../../numen/test");
const phrasesFile = process.argv[3] || path.join(testDir, "test.phrases");
const audioFile = process.argv[4] || path.join(testDir, "test.wav");

require(path.join(dist, "wasm_exec.js")); // defines globalThis.Go
const createVosk = require(path.join(dist, "vosk.js"));
const { createNumenFS } = require(path.join(dist, "numen-fs.js"));
const { startNumen } = require(path.join(dist, "numen-web.js"));
const { getModelArrayBuffer } = require("./model.js");

const read = (f) => {
	const b = fs.readFileSync(f);
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

getModelArrayBuffer(dist).then((modelZip) => startNumen({
	createVosk,
	Go: globalThis.Go,
	createNumenFS,
	files: {
		voskWasm: read(path.join(dist, "vosk.wasm")),
		numenWasm: read(path.join(dist, "numen.wasm")),
		modelZip,
		phrasesTar: read(path.join(dist, "phrases.tar")),
		extra: { "/test/test.phrases": read(phrasesFile), "/test/test.wav": read(audioFile) },
	},
	args: ["--audio=/test/test.wav", "--phraselog=/dev/numen/phraselog", "/test/test.phrases"],
	on: {
		phrase: (p) => console.log(p),
		action: (a) => console.error("  action: " + a),
		log: (l) => console.error(l),
	},
})).then((numen) => numen.done).then((code) => {
	process.exitCode = code;
}).catch((err) => {
	console.error(err);
	process.exit(1);
});
