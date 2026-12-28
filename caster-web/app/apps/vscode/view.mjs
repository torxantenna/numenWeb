// Shows VS Code (frame.html) in a frame, which is loaded when VS Code is first
// brought to the front.
import { pressAll } from "./keys.mjs";

export class VSCodeView {
	#frame = null;

	constructor(root, model, onchange) {
		this.model = model;
		this.onchange = onchange;
		this.root = root;
		root.classList.add("vscode");
		root.innerHTML = `<div class="v-bar"><span class="v-title"></span><button type="button">Start again</button></div>
			<div class="v-window"><p class="v-status" role="status"></p></div>`;
		[this.title, this.again, this.window, this.status] =
			[".v-title", "button", ".v-window", ".v-status"].map((s) => root.querySelector(s));
		this.again.title = "Puts the files back as they were at first";
		this.again.onclick = () => this.#start();
		this.render();
	}

	show() {
		if (!this.#frame) this.#start();
	}

	#start() {
		this.#frame?.remove();
		this.model.disconnect();
		this.root.classList.remove("full");
		this.status.textContent = "Loading VS Code… (about 8 MB the first time)";
		this.render();
		const frame = document.createElement("iframe");
		frame.title = "Visual Studio Code";
		frame.allow = "clipboard-read; clipboard-write";
		frame.src = new URL("frame.html", import.meta.url).href;
		this.#frame = frame;
		frame.onerror = () => this.#fail("it didn't load");
		frame.onload = () => this.#connect(frame).catch((err) => this.#fail(err.message));
		this.window.append(frame);
	}

	#fail(why) {
		this.status.textContent = `VS Code couldn't start: ${why}`;
	}

	async #connect(frame) {
		const win = frame.contentWindow;
		if (!win.ready) throw new Error("its page didn't load");
		const { model } = this;
		Object.defineProperty(win.host, "clipboard", {
			get: () => model.desktop.clipboard,
			set: (text) => {
				model.desktop.clipboard = text;
				this.onchange();
			},
		});
		win.host.onFullScreen = (full) => this.root.classList.toggle("full", full);
		await win.ready;
		if (this.#frame !== frame) return; // started again
		const update = () => {
			model.title = win.document.title;
			this.render();
			this.onchange();
		};
		new win.MutationObserver(update).observe(win.document.head, { subtree: true, childList: true, characterData: true });
		update();
		this.status.textContent = "";
		model.connect((chords) => pressAll(win, chords));
	}

	render() {
		this.title.textContent = this.model.title;
	}
}
