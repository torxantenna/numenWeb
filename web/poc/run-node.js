// Runs the proof of concept in Node, on Numen's own test recording:
//
//	node run-node.js DIST [PHRASES] [AUDIO]
//
// DIST holds the build output (vosk.js, vosk.wasm, numen-poc.wasm,
// wasm_exec.js and model.tar). PHRASES and AUDIO default to numen/test.
// It prints each recognized phrase on its own line, like numen/test/test.sh
// expects, and exits non-zero if anything goes wrong.

"use strict";

const fs = require("fs");
const path = require("path");

const dist = path.resolve(process.argv[2] || "dist");
const testDir = path.join(__dirname, "../../numen/test");
const phrasesFile = process.argv[3] || path.join(testDir, "test.phrases");
const audioFile = process.argv[4] || path.join(testDir, "test.wav");

require(path.join(dist, "wasm_exec.js")); // defines globalThis.Go
const createVosk = require(path.join(dist, "vosk.js"));
const { startNumenPoc } = require("./loader.js");

const read = (f) => {
	const b = fs.readFileSync(f);
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

startNumenPoc(
	createVosk,
	globalThis.Go,
	{
		voskWasm: read(path.join(dist, "vosk.wasm")),
		modelTar: read(path.join(dist, "model.tar")),
		goWasm: read(path.join(dist, "numen-poc.wasm")),
		phrases: fs.readFileSync(phrasesFile, "utf8"),
		audio: read(audioFile),
	},
	(phrase, action) => {
		console.log(phrase);
		console.error(`  [${phrase}] -> ${action}`);
	},
	(msg) => console.error(msg),
).catch((err) => {
	console.error(err);
	process.exit(1);
});
