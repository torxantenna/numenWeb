// Draws the imitation of Git Bash: a terminal (xterm.js), joined to the machine
// in vm-worker.mjs. The machine is downloaded and started when Git Bash is
// first brought to the front.
import { Terminal } from "../../xterm/xterm.mjs";
import { FitAddon } from "../../xterm/addon-fit.mjs";

const MB = (n) => `${(n / 1e6).toFixed(1)} MB`;

export class GitBashView {
	#worker = null;
	#fit = new FitAddon();

	// site is site.json's contents.
	constructor(root, model, onchange, site) {
		this.model = model;
		this.state = { ...site.vm, url: new URL(site.vm.url, document.baseURI).href };
		root.classList.add("gitbash");
		root.innerHTML = `<div class="g-bar"><span class="g-title"></span><button type="button">Start again</button></div>
			<div class="g-screen"><div class="g-term"></div><p class="g-status" role="status"></p></div>`;
		[this.title, this.again, this.term, this.status] =
			[".g-title", "button", ".g-term", ".g-status"].map((s) => root.querySelector(s));
		this.again.title = "Puts the files back as they were at first";
		this.again.onclick = () => this.#start();
		this.terminal = new Terminal({
			cursorBlink: true, fontSize: 14, rows: 24, cols: 80,
			theme: {
				background: "#000000", foreground: "#d0d0d0", cursor: "#d0d0d0", green: "#3fc93f", magenta: "#d670d6",
				yellow: "#c8c830", cyan: "#33c7c7", red: "#f0605a", blue: "#7096ff",
			},
		});
		this.terminal.loadAddon(this.#fit);
		this.terminal.onData((text) => model.send(text));
		this.terminal.onResize(({ rows, cols }) => this.#worker?.postMessage({ type: "resize", rows, cols }));
		// Tab is bash's, but shift+Tab leaves the terminal, for those without a
		// mouse.
		this.terminal.attachCustomKeyEventHandler((e) => !(e.key === "Tab" && e.shiftKey));
		model.onchange = () => {
			this.render();
			onchange();
		};
		this.render();
	}

	// Called whenever Git Bash is brought to the front.
	show() {
		if (!this.terminal.element) {
			this.terminal.open(this.term);
			new ResizeObserver(() => this.#fit.fit()).observe(this.term);
		}
		this.#fit.fit();
		if (!this.#worker) this.#start();
	}

	#start() {
		this.#worker?.terminate();
		this.model.disconnect();
		this.terminal.reset();
		this.render();
		this.#say("Starting…");
		const worker = new Worker(new URL("vm-worker.mjs", import.meta.url), { type: "module" });
		this.#worker = worker;
		const { rows, cols } = this.terminal;
		worker.onmessage = ({ data: m }) => {
			switch (m.type) {
			case "progress":
				this.#say(m.loaded < m.total ? `Downloading… ${MB(m.loaded)} of ${MB(m.total)}` : "Starting…");
				break;
			case "output":
				this.#say("");
				this.model.output(m.bytes);
				this.terminal.write(m.bytes);
				break;
			case "ready":
				// It may have changed since.
				if (this.terminal.rows !== rows || this.terminal.cols !== cols) {
					worker.postMessage({ type: "resize", rows: this.terminal.rows, cols: this.terminal.cols });
				}
				this.model.connect((bytes) => worker.postMessage({ type: "input", bytes }));
				break;
			case "error":
				this.#say(`Git Bash couldn't start: ${m.msg}`);
				break;
			}
		};
		worker.onerror = (e) => this.#say(`Git Bash couldn't start: ${e.message ?? "its worker didn't load"}`);
		worker.postMessage({ type: "start", state: this.state, rows, cols });
	}

	#say(text) {
		if (this.status.textContent !== text) this.status.textContent = text;
	}

	render() {
		this.title.textContent = this.model.title;
	}
}
