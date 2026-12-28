// A web server for the tests in a browser.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const types = {
	".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
	".wasm": "application/wasm", ".zip": "application/zip", ".svg": "image/svg+xml", ".ttf": "font/ttf",
};

// Serves directories on a free port, with the headers that make pages
// cross-origin isolated unless isolate is false. mounts maps a path prefix, ""
// or like "hf/", to a directory, or a file's path to a file; the longest that
// fits is used.
// cache lets the browser keep the files, and what it compiled them to.
export function serve(mounts, { isolate = true, cache = false } = {}) {
	const prefixes = Object.keys(mounts).sort((a, b) => b.length - a.length);
	const server = http.createServer((req, res) => {
		let name = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
		if (name === "" || name.endsWith("/")) name += "index.html";
		const prefix = prefixes.find((p) => name.startsWith(p));
		const root = prefix === undefined ? null : path.resolve(mounts[prefix]);
		const file = root && path.resolve(root, `./${path.normalize(name.slice(prefix.length))}`);
		if (!(name === prefix || file?.startsWith(root + path.sep)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, {
			"Content-Type": types[path.extname(file)] || "application/octet-stream",
			"Content-Length": fs.statSync(file).size,
			...isolate ? { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } : {},
			// After a redirect from another origin (Hugging Face), the page's
			// request comes from an opaque origin.
			"Access-Control-Allow-Origin": "*",
			...cache ? { "Cache-Control": "max-age=3600" } : {},
		});
		fs.createReadStream(file).pipe(res);
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}
