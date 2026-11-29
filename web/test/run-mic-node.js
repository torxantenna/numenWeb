// Feeds a WAV file to numen's WebAssembly build through the same path as the
// browser's microphone: the resampler in mic-worklet.js, then the
// /dev/numen/microphone device, with numen's default phrase files.
//
//	node run-mic-node.js DIST FILE.wav
//
// The WAV can have any sample rate (16-bit PCM). Prints each recognized phrase
// followed by the dotool commands it produced, one line per phrase:
//
//	troy cap: key ctrl+x:c

"use strict";

const fs = require("fs");
const path = require("path");

const dist = path.resolve(process.argv[2] || "dist");
const wavFile = process.argv[3];

require(path.join(dist, "wasm_exec.js"));
const createVosk = require(path.join(dist, "vosk.js"));
const { createNumenFS } = require(path.join(dist, "numen-fs.js"));
const { startNumen } = require(path.join(dist, "numen-web.js"));
const { getModelArrayBuffer } = require("./model.js");
const { Resampler, Chunker } = require(path.join(dist, "mic-worklet.js"));

// Returns { rate, samples: Float32Array } for a 16-bit PCM WAV (first channel).
function readWav(file) {
	const b = fs.readFileSync(file);
	let off = 12, rate = 0, channels = 1, data = null;
	while (off + 8 <= b.length) {
		const id = b.toString("ascii", off, off + 4);
		let size = b.readUInt32LE(off + 4);
		if (id === "data" && (size === 0 || size > b.length - off - 8)) size = b.length - off - 8; // streamed WAVs
		if (id === "fmt ") {
			channels = b.readUInt16LE(off + 10);
			rate = b.readUInt32LE(off + 12);
		} else if (id === "data") {
			data = b.subarray(off + 8, off + 8 + size);
		}
		off += 8 + size + (size & 1);
	}
	const n = Math.floor(data.length / 2 / channels);
	const samples = new Float32Array(n);
	for (let i = 0; i < n; i++) samples[i] = data.readInt16LE(i * 2 * channels) / 32768;
	return { rate, samples };
}

const read = (f) => {
	const b = fs.readFileSync(f);
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

let actions = [];
getModelArrayBuffer(dist).then((modelZip) => startNumen({
	createVosk,
	Go: globalThis.Go,
	createNumenFS,
	files: {
		voskWasm: read(path.join(dist, "vosk.wasm")),
		numenWasm: read(path.join(dist, "numen.wasm")),
		modelZip,
		phrasesTar: read(path.join(dist, "phrases.tar")),
	},
	on: {
		// Called from numen's first read of the microphone, which happens before
		// startNumen returns, so feed the audio once this has unwound.
		listening: () => setTimeout(() => {
			actions = []; // the handler's setup commands
			const { rate, samples } = readWav(wavFile);
			const resampler = new Resampler(rate);
			const chunker = new Chunker((buf) => numen.audio(buf));
			// Feed it in pieces, as an AudioWorklet would, then a second of silence
			// so numen sees the end of the last sentence.
			for (let i = 0; i < samples.length; i += 128) chunker.push(resampler.push(samples.subarray(i, i + 128)));
			chunker.push(resampler.push(new Float32Array(rate)));
			numen.endAudio();
		}),
		phrase(p) {
			console.log(`${p}: ${actions.map((x) => x.trim()).join("; ")}`.trimEnd());
			actions = [];
		},
		action: (a) => actions.push(a),
		log: (l) => console.error(l),
	},
})).then((n) => {
	numen = n;
	return n.done;
}).then((code) => {
	process.exitCode = code;
}).catch((err) => {
	console.error(err);
	process.exit(1);
});
let numen;
