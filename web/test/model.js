// The speech model for the tests: the same file the page downloads (MODEL in
// app/numen-web.js), checked against its checksum. It's downloaded the first
// time and kept in web/cache.

"use strict";

const fs = require("fs");
const path = require("path");

const CACHE = path.join(__dirname, "../cache");

// Returns the model zip as a Buffer.
async function getModel(dist) {
	const { MODEL, checkModel } = require(path.join(dist, "numen-web.js"));
	const file = path.join(CACHE, path.basename(new URL(MODEL.url).pathname));
	if (fs.existsSync(file)) {
		const buf = fs.readFileSync(file);
		await checkModel(buf);
		return buf;
	}
	console.error(`Downloading ${MODEL.url}`);
	const res = await fetch(MODEL.url);
	if (!res.ok) throw new Error(`${MODEL.url}: ${res.status} ${res.statusText}`);
	const buf = Buffer.from(await res.arrayBuffer());
	await checkModel(buf);
	fs.mkdirSync(CACHE, { recursive: true });
	fs.writeFileSync(file + ".tmp", buf);
	fs.renameSync(file + ".tmp", file);
	return buf;
}

// The same, as an ArrayBuffer of its own.
async function getModelArrayBuffer(dist) {
	const b = await getModel(dist);
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

module.exports = { getModel, getModelArrayBuffer };
