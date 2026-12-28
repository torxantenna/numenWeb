// Web Worker that runs the imitation Git Bash's machine (vm.mjs).
//
// Messages from the page:
//   { type: "start", state, rows, cols }  state: the machine's saved state:
//                                         { url, size, sha256 }
//   { type: "input", bytes }              typed in the terminal
//   { type: "resize", rows, cols }
// Messages to the page:
//   { type: "progress", loaded, total }   bytes downloaded
//   { type: "ready" }                     bash is starting
//   { type: "output", bytes }             for the terminal
//   { type: "error", msg }
import { V86 } from "../../v86/libv86.mjs";
import { cache, cached, fetchAll, unbrotli } from "../../files.mjs";
import { Machine } from "./vm.mjs";

const CACHE = "caster-gitbash";
let machine = null;

async function start({ state, rows, cols }) {
	let packed = await cached(CACHE, state);
	if (!packed) {
		[packed] = await fetchAll([state], (loaded, total) => postMessage({ type: "progress", loaded, total }));
		await cache(CACHE, state, packed, [state.url]);
	}
	const bytes = await unbrotli(packed);
	machine = new Machine(V86, {
		wasm_path: new URL("../../v86/v86.wasm", import.meta.url).href,
		initial_state: { buffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) },
	}, (output) => postMessage({ type: "output", bytes: output }));
	await machine.ready;
	await machine.go(rows, cols);
	postMessage({ type: "ready" });
}

onmessage = ({ data: m }) => {
	switch (m.type) {
	case "start":
		start(m).catch((err) => postMessage({ type: "error", msg: String(err?.message ?? err) }));
		break;
	case "input":
		machine?.send(m.bytes);
		break;
	case "resize":
		machine?.resize(m.rows, m.cols);
		break;
	}
};
