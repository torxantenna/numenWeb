// Tests the demo page end to end in headless Chromium, with a WAV file standing
// in for the microphone:
//
//	node test-browser.js DIST [SPEECH.wav]
//
// It clicks "Start listening" and checks that the page shows the phrases and
// actions numen should produce for test/speech.wav. Needs Playwright with
// Chromium. Set SCREENSHOT=file.png to save a screenshot at the end, and
// BASE_URL to test a running server (such as the Docker image) instead of
// serving DIST.

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const dist = path.resolve(process.argv[2] || "dist");
const speech = path.resolve(process.argv[3] || path.join(__dirname, "speech.wav"));

// What test/speech.wav should give, in order: [phrase, actions shown].
const EXPECTED = [
	["troy", ""],
	["cap", "key ctrl+c"],
	["nerd", "key n"],
	["urge", "key u"],
	["made", "key m"],
	["each", "key e"],
	["nerd", "key n"],
	["yes", "key Return"],
];

const types = {
	".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm",
	".tar": "application/x-tar",
};

function serve(dir) {
	const server = http.createServer((req, res) => {
		const name = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
		const file = path.join(dir, path.normalize(name));
		if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, {
			"Content-Type": types[path.extname(file)] || "application/octet-stream",
			"Content-Length": fs.statSync(file).size,
		});
		fs.createReadStream(file).pipe(res);
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

(async () => {
	const server = process.env.BASE_URL ? null : await serve(dist);
	const base = process.env.BASE_URL || `http://127.0.0.1:${server.address().port}/`;
	const browser = await chromium.launch({
		args: [
			"--use-fake-ui-for-media-stream",
			"--use-fake-device-for-media-stream",
			`--use-file-for-fake-audio-capture=${speech}%noloop`,
			"--autoplay-policy=no-user-gesture-required",
		],
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
		page.on("pageerror", (e) => console.error("pageerror:", e));
		await page.goto(base);
		await page.click("#start");

		const rows = () => page.$$eval("#feed li", (lis) => lis.map((li) => [
			li.querySelector(".phrase").textContent,
			[...li.querySelectorAll(".act")].map((a) => a.textContent).join("; "),
		]));
		const deadline = Date.now() + 180000;
		let got = [];
		while (Date.now() < deadline) {
			got = await rows();
			if (got.length >= EXPECTED.length) break;
			const status = await page.textContent("#status");
			if (/wrong|exited/.test(status)) break;
			await page.waitForTimeout(500);
		}
		await page.waitForTimeout(1000); // let any trailing actions arrive
		got = await rows();
		console.error("status: " + (await page.textContent("#status")));
		for (const [p, a] of got) console.error(`${p}: ${a}`);
		if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });

		const want = JSON.stringify(EXPECTED);
		if (JSON.stringify(got.slice(0, EXPECTED.length)) !== want) {
			console.error("FAILED TEST (browser): want " + want);
			console.error((await page.textContent("#log")).trim());
			process.exitCode = 1;
		} else {
			console.log("PASSED TEST (browser)");
		}
	} finally {
		await browser.close();
		if (server) server.close();
	}
})().catch((err) => {
	console.error(err);
	process.exit(1);
});
