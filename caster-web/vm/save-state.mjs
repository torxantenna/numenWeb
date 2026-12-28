// Starts the imitation Git Bash's machine, and saves its state once it's ready:
//
//   node vm/save-state.mjs KERNEL ROOT BIOSDIR OUT
//
// ROOT is a directory with the machine's files, which become its initramfs.
import fs from "node:fs";
import path from "node:path";
import { V86 } from "v86";
import { Machine } from "../app/apps/gitbash/vm.mjs";

const [kernel, root, biosDir, out] = process.argv.slice(2);

// A cpio archive ("newc") of a directory, with everything owned by root.
function cpio(dir) {
	const parts = [];
	let ino = 0;
	const pad = (n) => Buffer.alloc((4 - (n % 4)) % 4);
	const add = (name, mode, data = Buffer.alloc(0), major = 0, minor = 0) => {
		const n = Buffer.from(name + "\0");
		const head = [++ino, mode, 0, 0, 1, 0, data.length, 0, 0, major, minor, n.length, 0]
			.map((v) => v.toString(16).padStart(8, "0")).join("");
		parts.push(Buffer.from("070701" + head), n, pad(110 + n.length), data, pad(data.length));
	};
	const walk = (sub) => {
		for (const name of fs.readdirSync(path.join(dir, sub)).sort()) {
			const rel = path.join(sub, name);
			const file = path.join(dir, rel);
			const stat = fs.lstatSync(file);
			if (stat.isSymbolicLink()) add(rel, stat.mode, Buffer.from(fs.readlinkSync(file)));
			else if (stat.isDirectory()) { add(rel, stat.mode); walk(rel); }
			else if (stat.isFile()) add(rel, stat.mode, fs.readFileSync(file));
		}
	};
	walk("");
	add("dev/console", 0o20600, undefined, 5, 1);
	add("dev/null", 0o20666, undefined, 1, 3);
	add("TRAILER!!!", 0);
	return Buffer.concat(parts);
}

const buffer = (b) => ({ buffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) });
let output = "";
const machine = new Machine(V86, {
	wasm_path: path.join(import.meta.dirname, "../node_modules/v86/build/v86.wasm"),
	bios: buffer(fs.readFileSync(path.join(biosDir, "seabios.bin"))),
	vga_bios: buffer(fs.readFileSync(path.join(biosDir, "vgabios.bin"))),
	bzimage: buffer(fs.readFileSync(kernel)),
	initrd: buffer(cpio(root)),
	// Freed memory is zeroed, so the state compresses better.
	cmdline: "console=ttyS0 quiet init_on_free=1 mitigations=off random.trust_cpu=on rdinit=/init",
}, (bytes) => { output += Buffer.from(bytes).toString(); });
const timer = setTimeout(() => {
	console.error(`The machine didn't start:\n${output}`);
	process.exit(1);
}, 120000);
await machine.hears("READY");
const git = (await machine.run("git --version; cd /c/Users/you/project && git log --oneline --all; git status --short; sync")).trim();
console.log(git);
if (output.trim()) console.log(`Printed while starting:\n${output.trim()}`);
fs.writeFileSync(out, Buffer.from(await machine.emulator.save_state()));
clearTimeout(timer);
process.exit(0);
