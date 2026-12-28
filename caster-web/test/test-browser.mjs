// Tests the page end to end in headless Chromium, with WAV files standing in
// for the microphone:
//
//   node test/test-browser.mjs SITE HF [FILE.wav...]
//   node test/test-browser.mjs URL [FILE.wav...]
//
// SITE is dist/site (build-site.sh), served with the headers that make it
// cross-origin isolated, and HF is dist/hf (build-hf.sh), served under /hf/:
// the page's requests to Hugging Face are redirected there, as Hugging Face
// redirects them to its CDN. They're the same files, checked against the same
// checksums. The files (by default test/wav's six) are
// played one after another, with silence between, as the microphone.
// Chromium plays them over and over; the test stops when the page has shown
// as many recognitions as there are files, and prints what it shows, as
// test.sh's other tests do:
//
//   heard: numb forty two
//   keys: type 42
//
// If "new tab" is among them, it also checks that it opened a tab in the
// imitation of Chrome, and that with no application in front ("Keys only")
// Caster no longer has that command.
//
// APP=gitbash brings the imitation of Git Bash to the front first, and checks,
// if "get status" and "shock" are the first two files, that git answered. It
// also types in its terminal, and starts it again, which mustn't download it
// again.
//
// APP=vscode brings VS Code to the front first, and checks, if "line six" and
// "comment line" are the first two files, that line 6 became a comment. It also
// types in it, goes to another application and back, starts it again, and goes to a
// definition in another file. VS Code itself comes from jsDelivr.
//
// Otherwise it reloads the page and starts again, and checks that the page took the
// model from Cache Storage instead of downloading it again.
//
// Given a URL instead, it tests the page there, as published (for example
// https://torxantenna.github.io/numenWeb/), with the model from Hugging Face
// itself, and with coi-serviceworker making the page cross-origin isolated,
// as it does for visitors.
//
// DICTATION chooses the dictation graph (default 3e-7). SCREENSHOT=file.png
// saves a screenshot. VERBOSE=1 shows the page's status as it changes. Needs
// Playwright with Chromium.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serve } from "./server.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const here = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
const remote = /^https?:\/\//.test(args[0]);
const [siteArg, hfArg] = remote ? [args[0]] : args;
const wavArgs = args.slice(remote ? 1 : 2);
const site = remote ? null : path.resolve(siteArg);
const hf = remote ? null : path.resolve(hfArg);
const wavs = wavArgs.length ? wavArgs : ["numb-forty-two", "say-hello-world", "sauce", "arch-brov-char",
	"dot-tau-com", "lease-ross"].map((n) => path.join(here, "wav", `${n}.wav`));
const dictation = process.env.DICTATION || "3e-7";

// The microphone: the files' samples (16 kHz 16-bit mono, after a 44-byte
// header), each followed by a second of silence, as one WAV file.
function concatWavs(files) {
	const silence = Buffer.alloc(32000);
	const pcm = Buffer.concat(files.flatMap((f) => [fs.readFileSync(f).subarray(44), silence]));
	const header = Buffer.alloc(44);
	header.write("RIFF", 0);
	header.writeUInt32LE(36 + pcm.length, 4);
	header.write("WAVEfmt ", 8);
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20); // PCM
	header.writeUInt16LE(1, 22); // mono
	header.writeUInt32LE(16000, 24);
	header.writeUInt32LE(32000, 28);
	header.writeUInt16LE(2, 32);
	header.writeUInt16LE(16, 34);
	header.write("data", 36);
	header.writeUInt32LE(pcm.length, 40);
	const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "caster-web-")), "microphone.wav");
	fs.writeFileSync(file, Buffer.concat([header, pcm]));
	return file;
}

// Whether the page is cross-origin isolated, waiting up to 30 s: published,
// coi-serviceworker reloads the page once to become so.
async function isolated(page) {
	for (const end = Date.now() + 30000; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
		try {
			await page.waitForLoadState("load");
			if (await page.evaluate(() => crossOriginIsolated) && await page.$("#start")) return true;
		} catch {
			// The page was navigating.
		}
	}
	return false;
}

const server = remote ? null : await serve({ "": site, "hf/": hf });
const url = remote ? siteArg : `http://127.0.0.1:${server.address().port}/`;
const microphone = concatWavs(wavs);
const browser = await chromium.launch({
	args: [
		"--use-fake-ui-for-media-stream",
		"--use-fake-device-for-media-stream",
		`--use-file-for-fake-audio-capture=${microphone}`,
		"--autoplay-policy=no-user-gesture-required",
	],
});
let closing = false;
browser.on("disconnected", () => closing || console.error("the browser disconnected"));
let exit = 0;
try {
	// Locally, no service workers: the server sends the headers coi-serviceworker
	// would add, and Playwright can't route requests that a service worker makes.
	const context = await browser.newContext({ permissions: ["microphone"], serviceWorkers: remote ? "allow" : "block" });
	let modelRequests = 0;
	if (remote) {
		context.on("request", (req) => {
			if (req.url().startsWith("https://huggingface.co/")) modelRequests++;
		});
	} else {
		// Requests to Hugging Face are redirected to dist/hf's copies of the files.
		await context.route("https://huggingface.co/**", (route) => {
			modelRequests++;
			const name = new URL(route.request().url()).pathname.split("/resolve/")[1]?.split("/").slice(1).join("/");
			if (!name || !fs.existsSync(path.join(hf, name))) return route.fulfill({ status: 404 });
			return route.fulfill({
				status: 302,
				headers: { "Location": `${url}hf/${name}`, "Access-Control-Allow-Origin": "*" },
			});
		});
	}
	const page = await context.newPage();
	page.on("crash", () => console.error("the page crashed"));
	if (process.env.VERBOSE) {
		page.on("console", (msg) => console.error(`console: ${msg.text()}`));
		await page.exposeFunction("reportStatus", (text) => console.error(`status: ${text}`));
		await page.addInitScript(() => {
			new MutationObserver(() => {
				const el = document.getElementById("status");
				if (el && el.textContent !== window.lastStatus) window.reportStatus(window.lastStatus = el.textContent);
			}).observe(document, { subtree: true, childList: true, characterData: true });
		});
	}
	const errors = [];
	// VS Code reports some of its own workings as errors, such as a search
	// that's cancelled because another started.
	page.on("pageerror", (err) => { if (String(err) !== "Object") errors.push(String(err)); });
	page.on("console", (msg) => {
		if (msg.type() === "error" && !/vscode-web@|\/vscode\/out\//.test(msg.location().url)) errors.push(msg.text());
	});
	await page.goto(url);
	if (!(await isolated(page))) throw new Error("the page isn't cross-origin isolated");
	await page.check(`input[name=dictation][value="${dictation}"]`);
	const gitBash = process.env.APP === "gitbash";
	const terminal = page.locator(".gitbash .xterm-rows");
	const prompts = async (n) => {
		await page.waitForFunction((n) => document.querySelector(".gitbash .xterm-rows")?.textContent.split("MINGW64").length > n,
			n, { timeout: 60000 });
	};
	let machineRequests = 0;
	page.on("request", (req) => { if (req.url().endsWith("/state.bin.br")) machineRequests++; });
	if (gitBash) {
		const t = Date.now();
		await page.click("#switcher [data-app=gitbash]");
		await prompts(1);
		console.error(`Git Bash was ready after ${((Date.now() - t) / 1000).toFixed(1)} s`);
	}
	const vsCode = process.env.APP === "vscode";
	const editor = page.frameLocator(".vscode iframe");
	const code = () => editor.locator(".editor-group-container .view-lines").first().innerText()
		.then((text) => text.replaceAll("\u00a0", " "));
	const editorReady = async () => {
		await editor.locator(".view-line", { hasText: "Says hello" }).waitFor({ timeout: 60000 });
		await page.waitForFunction(() => document.querySelector(".v-status").textContent === "");
	};
	if (vsCode) {
		const t = Date.now();
		await page.click("#switcher [data-app=vscode]");
		await editorReady();
		console.error(`VS Code was ready after ${((Date.now() - t) / 1000).toFixed(1)} s`);
	}
	const t0 = Date.now();
	await page.click("#start");
	await page.waitForFunction(() => !document.getElementById("stop").hidden ||
		document.getElementById("status").textContent.startsWith("Something went wrong"), null, { timeout: 600000 });
	if (await page.$eval("#stop", (el) => el.hidden)) {
		throw new Error("the page reported an error; Python's output:\n" + await page.$eval("#log", (el) => el.textContent));
	}
	console.error(`listening after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
	await page.waitForFunction((n) => document.querySelectorAll("#feed li").length >= n, wavs.length,
		{ timeout: 120000 });
	await page.waitForTimeout(1500); // the last recognition's keys
	const items = await page.$$eval("#feed li", (lis) => lis.map((li) => ({
		heard: li.querySelector(".heard").textContent,
		keys: [...li.querySelectorAll(".act")].map((a) => a.textContent),
	})));
	for (const { heard, keys } of items.slice(0, wavs.length)) {
		console.log(`heard: ${heard}`);
		console.log(`keys: ${keys.join(" | ")}`);
	}
	const newTabs = items.slice(0, wavs.length).filter((i) => i.heard === "new tab").length;
	if (newTabs) {
		const tabs = await page.$$eval(".c-tab", (els) => els.length);
		// The microphone goes round again, so there may be another by now.
		if (tabs < 1 + newTabs) throw new Error(`“new tab” left ${tabs} tabs`);
	}
	if (gitBash) {
		const text = await terminal.innerText();
		if (!/On branch main/.test(text)) throw new Error(`git didn't answer; the terminal shows:\n${text}`);
	}
	if (vsCode) {
		const text = await code();
		if (!/\/\/ return shout/.test(text)) throw new Error(`line 6 isn't a comment:\n${text}`);
	}
	if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });

	if (newTabs) {
		await page.click("#switcher [data-app='']");
		// Leave out the utterance that was under way, and hear each file again.
		const count = () => document.querySelectorAll("#feed li").length;
		const from = await page.evaluate(count) + 1;
		await page.waitForFunction((n) => document.querySelectorAll("#feed li").length >= n, from + wavs.length,
			{ timeout: 120000 });
		const heard = await page.$$eval("#feed li .heard", (els) => els.map((el) => el.textContent));
		console.error(`heard with no application in front: ${heard.slice(from).join(", ")}`);
		if (heard.slice(from).includes("new tab")) throw new Error("“new tab” is active with no application in front");
	}

	if (gitBash) {
		await page.click("#stop");
		await page.click(".g-bar button");
		await prompts(1);
		await page.click(".g-term");
		await page.keyboard.type("cd src; echo $((6 * 7))-typed\n");
		await page.waitForFunction(() => /42-typed/.test(document.querySelector(".gitbash .xterm-rows").textContent) &&
			document.querySelector(".g-title").textContent.endsWith("/project/src"), null, { timeout: 20000 });
		if (machineRequests !== 1) throw new Error(`the machine was downloaded ${machineRequests} times`);
		console.error("typing works, and starting again used the cached machine");
		if (errors.length) throw new Error("errors on the page:\n" + errors.join("\n"));
	}

	if (vsCode) {
		await page.click("#stop");
		await page.waitForTimeout(1500);
		await editor.locator(".view-lines").first().click();
		await page.keyboard.press("Control+Home");
		await page.keyboard.type("// typed\n");
		await page.click("#switcher [data-app=chrome]");
		await page.click("#switcher [data-app=vscode]");
		if (!/typed/.test(await code())) throw new Error("VS Code doesn't have what was typed in it");
		await page.click(".v-bar button");
		await editorReady();
		if (/typed/.test(await code())) throw new Error("starting again kept what was typed");
		// Its language support, in workers of its own, takes a while to know
		// about other files.
		for (const end = Date.now() + 40000; ;) {
			await editor.locator(".view-lines").first().click();
			for (const key of ["Control+Home", "Control+ArrowRight", "Control+ArrowRight", "Control+ArrowRight", "F12"]) {
				await page.keyboard.press(key);
			}
			await page.waitForTimeout(1500);
			if ((await page.textContent(".v-title")).startsWith("shout.js")) break;
			if (Date.now() > end) throw new Error("“go to definition” doesn't find the other file");
		}
		console.error("typing, switching applications, starting again and “go to definition” work");
		if (errors.length) throw new Error("errors on the page:\n" + errors.join("\n"));
	}

	// Again, in the same browser: the model should come from Cache Storage.
	if (!gitBash && !vsCode) {
		const before = modelRequests;
		await page.reload();
		if (!(await isolated(page))) throw new Error("after a reload, the page isn't cross-origin isolated");
		await page.check(`input[name=dictation][value="${dictation}"]`);
		await page.click("#start");
		await page.waitForFunction(() => !document.getElementById("stop").hidden ||
			document.getElementById("status").textContent.startsWith("Something went wrong"), null, { timeout: 600000 });
		if (modelRequests !== before) throw new Error("after a reload, the page downloaded the model again");
		console.error("after a reload, the page used the cached model");
	}
	if (errors.length) {
		console.error("errors on the page:\n" + errors.join("\n"));
		exit = 1;
	}
} catch (err) {
	console.error(String(err.stack || err));
	exit = 1;
} finally {
	closing = true;
	await browser.close();
	server?.close();
	fs.rmSync(path.dirname(microphone), { recursive: true, force: true });
}
process.exit(exit);
