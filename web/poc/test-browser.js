// Runs the proof of concept in headless Chromium and checks it gets the same
// result as numen/test/test.sh:
//
//	node test-browser.js DIST
//
// Needs Playwright with Chromium installed.

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const dist = path.resolve(process.argv[2] || "dist");
const types = {
	".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm",
	".tar": "application/x-tar", ".wav": "audio/wav", ".phrases": "text/plain",
};

const server = http.createServer((req, res) => {
	const name = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
	const file = path.join(dist, path.normalize(name));
	if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) {
		res.writeHead(404).end();
		return;
	}
	res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
	fs.createReadStream(file).pipe(res);
});

(async () => {
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	const url = `http://127.0.0.1:${server.address().port}/index.html?autorun`;
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		page.on("console", (m) => console.error("console:", m.text()));
		page.on("pageerror", (e) => console.error("pageerror:", e));
		await page.goto(url);
		await page.waitForSelector("body[data-state]", { timeout: 120000 });
		const state = await page.getAttribute("body", "data-state");
		const log = await page.textContent("#log");
		const rows = await page.$$eval("#phrases tr", (trs) =>
			trs.map((tr) => [...tr.cells].map((td) => td.textContent)));
		console.error(log.trim());
		for (const [phrase, action] of rows) console.error(`${phrase} -> ${action}`);

		// test.phrases maps each phrase to "run echo X".
		const got = rows.map(([, action]) => action.replace(/^run echo /, "")).join(" ");
		if (state !== "done" || got !== "n u m e n") {
			console.error(`FAILED TEST: state=${state}, got "${got}", want "n u m e n"`);
			process.exitCode = 1;
		} else {
			console.log("PASSED TEST");
		}
	} finally {
		await browser.close();
		server.close();
	}
})().catch((err) => {
	console.error(err);
	process.exit(1);
});
