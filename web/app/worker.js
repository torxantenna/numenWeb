// Web Worker that runs numen. Vosk and numen have to share a thread, because
// the browser build of the Vosk binding calls the Emscripten module
// synchronously, and that thread shouldn't be the page's.
//
// Messages from the page:
//   { type: "start", args?, extra? }   download everything and start numen
//   { type: "audio", buf }             16 kHz 16-bit mono PCM (ArrayBuffer)
//   { type: "command", text }          write to numen's control pipe
// Messages to the page:
//   { type: "progress", loaded, total }
//   { type: "listening" }              numen is reading the microphone
//   { type: "phrase", text }           from --phraselog
//   { type: "action", line }           a dotool command
//   { type: "log", line }              numen's output and warnings
//   { type: "exit", code } and { type: "error", msg }

importScripts("vosk.js", "wasm_exec.js", "numen-fs.js", "numen-web.js");

const FILES = ["vosk.wasm", "numen.wasm", "model.tar", "phrases.tar"];

// Fetches the files, reporting the combined progress. files.json has their
// sizes, since Content-Length is the compressed size when the server
// compresses them, while the reader returns the uncompressed bytes.
async function fetchAll(urls) {
	const sizes = await fetch("files.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
	const responses = await Promise.all(urls.map(async (url) => {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
		return res;
	}));
	const total = urls.reduce((sum, url, i) =>
		sum + (sizes[url] || Number(responses[i].headers.get("Content-Length")) || 0), 0);
	let loaded = 0;
	return Promise.all(responses.map(async (res) => {
		const reader = res.body.getReader();
		const parts = [];
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			parts.push(value);
			loaded += value.length;
			postMessage({ type: "progress", loaded, total });
		}
		return new Blob(parts).arrayBuffer();
	}));
}

let numen = null;

onmessage = async (e) => {
	const m = e.data;
	if (m.type === "audio") {
		if (numen) numen.audio(m.buf);
	} else if (m.type === "command") {
		if (numen) numen.command(m.text);
	} else if (m.type === "start" && !numen) {
		try {
			const [voskWasm, numenWasm, modelTar, phrasesTar] = await fetchAll(FILES);
			numen = await startNumen({
				createVosk,
				Go,
				createNumenFS,
				files: { voskWasm, numenWasm, modelTar, phrasesTar, extra: m.extra },
				args: m.args,
				on: {
					listening: () => postMessage({ type: "listening" }),
					phrase: (text) => postMessage({ type: "phrase", text }),
					action: (line) => postMessage({ type: "action", line }),
					log: (line) => postMessage({ type: "log", line }),
					exit: (code) => postMessage({ type: "exit", code }),
				},
			});
		} catch (err) {
			postMessage({ type: "error", msg: String((err && err.stack) || err) });
		}
	}
};
