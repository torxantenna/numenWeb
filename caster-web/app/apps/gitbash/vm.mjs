// The imitation Git Bash's machine: a PC emulated by v86, running Linux, bash
// and git, from a state saved after it had started (vm/build-vm.sh). Used by
// vm-worker.mjs in the page, by the tests in Node, and to build the state.
//
// Its first serial port is bash's terminal. Its second is a shell with no
// prompt, for sending commands that don't show there (see vm/init).
const MB = 1024 * 1024;
export const OPTIONS = {
	memory_size: 96 * MB, vga_memory_size: 2 * MB,
	disable_keyboard: true, disable_mouse: true, disable_speaker: true, uart1: true, autostart: true,
};

export class Machine {
	#emulator;
	#pending = []; // bytes from bash
	#answer = "";
	#waiting = null; // { marker, resolve } of the command under way
	#last = Promise.resolve(); // commands run one at a time
	#count = 0;

	// options: v86's, besides those above. onOutput gets bash's output, as
	// Uint8Arrays.
	constructor(V86, options, onOutput) {
		this.#emulator = new V86({ ...OPTIONS, ...options });
		this.ready = new Promise((resolve) => this.#emulator.add_listener("emulator-ready", resolve));
		this.#emulator.add_listener("serial0-output-byte", (byte) => {
			// Together, not a byte at a time.
			if (this.#pending.push(byte) === 1) {
				setTimeout(() => onOutput(Uint8Array.from(this.#pending.splice(0))), 4);
			}
		});
		this.#emulator.add_listener("serial1-output-byte", (byte) => {
			this.#answer += String.fromCharCode(byte);
			const at = this.#waiting ? this.#answer.indexOf(this.#waiting.marker) : -1;
			if (at < 0) return;
			const { resolve } = this.#waiting;
			this.#waiting = null;
			resolve(this.#answer.slice(0, at));
		});
	}

	get emulator() { return this.#emulator; }

	// Waits until the second port has said something.
	hears(marker) {
		return new Promise((resolve) => { this.#waiting = { marker, resolve }; });
	}

	// Types bytes in bash's terminal.
	send(bytes) { this.#emulator.serial_send_bytes(0, bytes); }

	// Runs a shell command unseen, and returns its output.
	run(command) {
		this.#last = this.#last.then(() => {
			const marker = `:done${++this.#count}:`;
			this.#answer = "";
			const answer = this.hears(marker);
			// The quotes keep the marker out of the command itself.
			const text = `{ ${command}\n} 2>&1 </dev/null; echo ":done""${this.#count}:"\n`;
			this.#emulator.serial_send_bytes(1, new TextEncoder().encode(text));
			return answer;
		});
		return this.#last;
	}

	// Starts bash, with the clock and the terminal's size set.
	go(rows, cols) { return this.run(`go ${Math.floor(Date.now() / 1000)} ${rows} ${cols}`); }

	resize(rows, cols) { return this.run(`stty -F /dev/ttyS0 rows ${rows} cols ${cols}`); }

	destroy() { return this.#emulator.destroy(); }
}
