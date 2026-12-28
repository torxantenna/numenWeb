// The imitation of Git Bash, as Caster sees it: its window's title, and the keys
// pressed in it, turned into what a terminal sends. The rest is real: bash and
// git run in a virtual machine (vm.mjs).
const TILDE = { Insert: 2, Delete: 3, Prior: 5, Next: 6, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21, F11: 23, F12: 24 };
const LETTER = { Up: "A", Down: "B", Right: "C", Left: "D", End: "F", Home: "H", F1: "P", F2: "Q", F3: "R", F4: "S" };

export class GitBash {
	constructor(desktop) {
		this.desktop = desktop;
		this.onchange = () => {}; // called when the title changes
		this.disconnect();
	}

	disconnect() {
		this.title = "MINGW64:/c/Users/you/project";
		this.pasteMode = false; // bash wants pasted text marked, so as not to run it
		this.cursorMode = false; // arrows are sent as less and vi ask
		this.type = null; // types bytes in the terminal, once there is one
		this.waiting = []; // what was typed before the machine was ready
		this.tail = "";
	}

	// type(bytes) types in the terminal.
	connect(type) {
		this.type = type;
		for (const text of this.waiting.splice(0)) this.send(text);
	}

	send(text) {
		if (this.type) this.type(new TextEncoder().encode(text));
		else this.waiting.push(text);
	}

	// Reads the terminal's output for what changes how it behaves.
	output(bytes) {
		const pattern = /\x1b\]0;([^\x07\x1b]*)\x07|\x1b\[\?(1|2004)([hl])/g;
		const text = this.tail + new TextDecoder().decode(bytes);
		let end = 0;
		for (const m of text.matchAll(pattern)) {
			end = m.index + m[0].length;
			if (m[1] !== undefined) {
				this.title = m[1];
				this.onchange();
			} else if (m[2] === "1") {
				this.cursorMode = m[3] === "h";
			} else {
				this.pasteMode = m[3] === "h";
			}
		}
		// A sequence may be cut in two: keep what follows the last escape.
		const escape = text.lastIndexOf("\x1b");
		this.tail = escape >= end ? text.slice(escape, escape + 500) : "";
	}

	paste(text) {
		text = text.replace(/\r?\n/g, "\r");
		this.send(this.pasteMode ? `\x1b[200~${text.replaceAll("\x1b", "")}\x1b[201~` : text);
	}

	press({ key, text, mods }) {
		const [shift, alt, ctrl] = ["shift", "alt", "ctrl"].map((m) => mods.includes(m));
		if (mods.includes("super")) return false;
		if (key === "Insert" && shift && !ctrl && !alt) {
			this.paste(this.desktop.clipboard);
			return true;
		}
		const sent = text ? this.#character(key, shift, ctrl) : this.#named(key, shift, alt, ctrl);
		if (sent === null) return false;
		this.send(text && alt ? `\x1b${sent}` : sent);
		return true;
	}

	#character(key, shift, ctrl) {
		if (!ctrl) return shift ? key.toUpperCase() : key;
		if (/^[a-z[\\\]^_@]$/i.test(key)) return String.fromCharCode(key.toUpperCase().charCodeAt(0) & 0x1f);
		return { " ": "\0", "/": "\x1f" }[key] ?? null;
	}

	#named(key, shift, alt, ctrl) {
		const modifier = 1 + shift + 2 * alt + 4 * ctrl;
		switch (key) {
		case "Return": return alt ? null : "\r";
		case "Escape": return "\x1b";
		case "BackSpace": return ctrl ? "\x1f" : alt ? "\x1b\x7f" : "\x7f";
		case "Tab": return ctrl || alt ? null : shift ? "\x1b[Z" : "\t";
		}
		if (Object.hasOwn(TILDE, key)) return `\x1b[${TILDE[key]}${modifier > 1 ? `;${modifier}` : ""}~`;
		if (!Object.hasOwn(LETTER, key)) return null;
		if (modifier > 1) return `\x1b[1;${modifier}${LETTER[key]}`;
		return `\x1b${/^F\d/.test(key) || this.cursorMode ? "O" : "["}${LETTER[key]}`;
	}
}
