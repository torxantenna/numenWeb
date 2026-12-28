// The imitation of VS Code, as Caster sees it. It's VS Code itself, in a frame
// (view.mjs), so this has only its window's title, and passes the keys on.
export class VSCode {
	constructor(desktop) {
		this.desktop = desktop;
		this.disconnect();
	}

	disconnect() {
		this.title = "Visual Studio Code";
		this.pressAll = null; // presses chords in the frame, once it's there
		this.last = Promise.resolve(); // when the keys before have been pressed
		this.waiting = []; // chords pressed before that
	}

	connect(pressAll) {
		this.pressAll = pressAll;
		this.#send(this.waiting.splice(0));
	}

	// Keys are pressed in order, however long VS Code takes over each.
	#send(chords) {
		const { pressAll } = this;
		this.last = this.last.then(() => pressAll(chords)).catch((err) => console.error(err));
		return this.last;
	}

	// All at once, since VS Code needs pauses between some.
	pressAllKeys(chords) {
		if (this.pressAll) return this.#send(chords);
		this.waiting.push(...chords);
		return true;
	}
}
