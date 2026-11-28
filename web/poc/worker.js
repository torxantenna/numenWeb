// Web Worker that runs the proof of concept. Vosk and Numen's Go code have to
// share a thread, because the Go stand-in for the Vosk binding calls the
// Emscripten module synchronously, and that thread shouldn't be the page's.

importScripts("vosk.js", "wasm_exec.js", "loader.js");

async function fetchBuffer(url) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
	return res.arrayBuffer();
}

onmessage = async (e) => {
	const { phrasesUrl, audioUrl } = e.data;
	const log = (msg) => postMessage({ type: "log", msg });
	try {
		const t = Date.now();
		const [voskWasm, modelTar, goWasm, phrases, audio] = await Promise.all([
			fetchBuffer("vosk.wasm"),
			fetchBuffer("model.tar"),
			fetchBuffer("numen-poc.wasm"),
			fetch(phrasesUrl).then((r) => r.text()),
			fetchBuffer(audioUrl),
		]);
		log(`downloaded ${((voskWasm.byteLength + modelTar.byteLength + goWasm.byteLength) / 1e6).toFixed(1)} MB: ${Date.now() - t} ms`);
		await startNumenPoc(
			createVosk,
			Go,
			{ voskWasm, modelTar, goWasm, phrases, audio },
			(phrase, action) => postMessage({ type: "phrase", phrase, action }),
			log,
		);
		postMessage({ type: "done" });
	} catch (err) {
		postMessage({ type: "error", msg: String(err && err.stack || err) });
	}
};
