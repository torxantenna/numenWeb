// Downloading, keeping and unpacking big files, for the workers.

async function sha256Hex(buf) {
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
	return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Downloads files ({ url, size } each), reporting the combined progress to
// onProgress(loaded, total), and returns them as ArrayBuffers. The sizes come
// from site.json, since Content-Length is the compressed size when a server
// compresses a file. A file that has a sha256 is checked against it.
export async function fetchAll(files, onProgress) {
	const total = files.reduce((sum, f) => sum + f.size, 0);
	let loaded = 0;
	onProgress(loaded, total);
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
			onProgress(loaded, total);
		}
		const buf = await new Blob(parts).arrayBuffer();
		if (f.sha256 && await sha256Hex(buf) !== f.sha256) throw new Error(`${f.url} doesn't match its checksum`);
		return buf;
	}));
}

// Hugging Face tells browsers not to cache its files, and GitHub Pages only for
// a few minutes, so big files are kept in Cache Storage, under their URLs, in
// the cache `name`. Cache Storage is missing over plain HTTP (except on
// localhost) and can fail in private windows; then they're downloaded each
// time.
export async function cached(name, file) {
	try {
		const c = await caches.open(name);
		const res = await c.match(file.url);
		if (!res) return null;
		const buf = await res.arrayBuffer();
		if (await sha256Hex(buf) === file.sha256) return buf;
		await c.delete(file.url);
	} catch {}
	return null;
}

// Keeps a file, and drops those in the same cache that aren't among the URLs
// `keep`.
export async function cache(name, file, buf, keep) {
	try {
		const c = await caches.open(name);
		await c.put(file.url, new Response(buf));
		const urls = keep.map((url) => new URL(url, location.href).href);
		for (const req of await c.keys()) {
			if (!urls.includes(req.url)) await c.delete(req);
		}
	} catch {}
}

// Decompresses Brotli: with the browser's DecompressionStream where it can
// (Firefox and Safari), otherwise with Google's JavaScript decoder.
export async function unbrotli(buf) {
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
