// Lets the worker see the desktop (desktop.mjs), which is on the page. The
// worker's thread stays in Dragonfly's recognition loop, so it can't take
// messages; the page writes the window in front and the clipboard to a
// SharedArrayBuffer instead, whenever they change.
//
// Caster presses keys and then reads the clipboard they should have changed,
// so the worker numbers the messages that change the desktop, and waits until
// the page has said that it has dealt with them.
const ACK = 0; // the number of the last message the page dealt with
const VERSION = 1; // odd while the page is writing
const LENGTH = 2; // of the state, in bytes of JSON
const HEADER = 3 * 4;
const CLIPBOARD_CHARS = 40000; // at most 6 bytes each, as JSON

export const DESK_BYTES = 256 * 1024;

export class DeskWriter {
	constructor(sab) {
		this.header = new Int32Array(sab, 0, 3);
		this.bytes = new Uint8Array(sab, HEADER);
	}

	write(desktop) {
		const { executable, title } = desktop.foreground();
		const json = new TextEncoder().encode(JSON.stringify({
			executable,
			title: title.slice(0, 200),
			clipboard: desktop.clipboard.slice(0, CLIPBOARD_CHARS),
		}));
		Atomics.add(this.header, VERSION, 1);
		this.bytes.set(json);
		Atomics.store(this.header, LENGTH, json.length);
		Atomics.add(this.header, VERSION, 1);
	}

	ack(seq) {
		// One that took long may be dealt with after a later one.
		Atomics.store(this.header, ACK, Math.max(seq, Atomics.load(this.header, ACK)));
		Atomics.notify(this.header, ACK);
	}
}

export class DeskReader {
	// send(message) posts a message to the page.
	constructor(sab, send) {
		this.header = new Int32Array(sab, 0, 3);
		this.bytes = new Uint8Array(sab, HEADER);
		this.send = send;
		this.seq = 0;
	}

	read() {
		for (;;) {
			const version = Atomics.load(this.header, VERSION);
			if (version % 2 === 0) {
				const json = this.bytes.slice(0, Atomics.load(this.header, LENGTH));
				if (Atomics.load(this.header, VERSION) === version) return JSON.parse(new TextDecoder().decode(json));
			}
		}
	}

	// Sends a message that changes the desktop, and waits until the page has
	// dealt with it, or for a second: a page in the background can be slow,
	// and Caster should go on.
	request(message) {
		const seq = ++this.seq;
		this.send({ ...message, seq });
		const deadline = performance.now() + 1000;
		for (;;) {
			const ack = Atomics.load(this.header, ACK);
			const left = deadline - performance.now();
			if (ack >= seq || left <= 0) return;
			Atomics.wait(this.header, ACK, ack, left);
		}
	}
}
