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

// The page's own files. The model comes from elsewhere: see MODEL in
// numen-web.js.
const FILES = ["vosk.wasm", "numen.wasm", "phrases.tar"];

// Fetches the files, reporting the combined progress. files.json has their
// sizes, since Content-Length is the compressed size when the server
// compresses them, while the reader returns the uncompressed bytes.
async function fetchAll(urls) {
	const sizes = await fetch("files.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
	sizes[MODEL.url] = MODEL.size;
	const responses = await Promise.all(urls.map(async (url) => {
		const res = await fetch(url).catch((err) => {
			throw new Error(`Couldn't download ${url}: ${err.message}`);
		});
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

// The model server tells browsers not to cache it, so the worker keeps it in
// Cache Storage, under its URL, which is pinned. Cache Storage is missing over
// plain HTTP (except on localhost) and can fail in private windows, in which
// case the model is downloaded every time.
const MODEL_CACHE = "numen-model";

async function cachedModel() {
	try {
		const cache = await caches.open(MODEL_CACHE);
		const res = await cache.match(MODEL.url);
		if (!res) return null;
		const buf = await res.arrayBuffer();
		try {
			await checkModel(buf);
			return buf;
		} catch {
			await cache.delete(MODEL.url);
		}
	} catch {}
	return null;
}

async function cacheModel(buf) {
	try {
		const cache = await caches.open(MODEL_CACHE);
		await cache.put(MODEL.url, new Response(buf, { headers: { "Content-Type": "application/zip" } }));
		// Drop any model an earlier version of the page used.
		for (const req of await cache.keys()) {
			if (req.url !== MODEL.url) await cache.delete(req);
		}
	} catch {}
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
			let modelZip = await cachedModel();
			const [voskWasm, numenWasm, phrasesTar, downloaded] =
				await fetchAll(modelZip ? FILES : [...FILES, MODEL.url]);
			if (!modelZip) {
				await checkModel(downloaded);
				modelZip = downloaded;
				await cacheModel(modelZip);
			}
			numen = await startNumen({
				createVosk,
				Go,
				createNumenFS,
				files: { voskWasm, numenWasm, modelZip, phrasesTar, extra: m.extra },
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
