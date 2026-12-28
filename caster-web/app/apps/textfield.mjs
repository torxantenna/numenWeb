// A one-line text field: its text, the caret and the selection, and the
// editing keys, with no DOM. The selection runs from anchor to caret.
const isWord = (c) => /[\p{L}\p{N}_]/u.test(c);

export class TextField {
	constructor(value = "") {
		this.set(value);
	}

	// Sets the text, and puts the caret after it.
	set(value) {
		this.value = value;
		this.anchor = this.caret = value.length;
	}

	selectAll() {
		this.anchor = 0;
		this.caret = this.value.length;
	}

	get start() { return Math.min(this.anchor, this.caret); }
	get end() { return Math.max(this.anchor, this.caret); }
	get selection() { return this.value.slice(this.start, this.end); }

	insert(text) {
		const { start, end } = this;
		text = text.replace(/[\r\n]+/g, " ");
		this.value = this.value.slice(0, start) + text + this.value.slice(end);
		this.anchor = this.caret = start + text.length;
	}

	// Where the caret goes from `from` in a direction (-1 or 1), by a character
	// or a word, stopping at the start of a word as on Windows.
	#step(from, direction, word) {
		const v = this.value;
		if (!word) {
			// Not between the halves of a surrogate pair.
			const pair = direction > 0 ? v.codePointAt(from) > 0xffff : from > 1 && v.codePointAt(from - 2) > 0xffff;
			return Math.max(0, Math.min(v.length, from + direction * (pair ? 2 : 1)));
		}
		let i = from;
		if (direction < 0) {
			while (i > 0 && !isWord(v[i - 1])) i--;
			while (i > 0 && isWord(v[i - 1])) i--;
		} else {
			while (i < v.length && isWord(v[i])) i++;
			while (i < v.length && !isWord(v[i])) i++;
		}
		return i;
	}

	// Returns whether the key means something in a text field.
	press({ key, text, mods }, desktop) {
		const ctrl = mods.includes("ctrl");
		const shift = mods.includes("shift");
		if (mods.includes("alt") || mods.includes("super")) return false;
		if (text && !ctrl) {
			this.insert(shift ? key.toUpperCase() : key);
			return true;
		}
		const moveTo = (to) => {
			this.caret = to;
			if (!shift) this.anchor = to;
		};
		const erase = (direction) => {
			if (this.anchor === this.caret) this.caret = this.#step(this.caret, direction, ctrl);
			this.insert("");
		};
		const arrow = (direction) => {
			// Without shift or ctrl, an arrow goes to that end of the selection.
			if (!shift && !ctrl && this.anchor !== this.caret) moveTo(direction < 0 ? this.start : this.end);
			else moveTo(this.#step(this.caret, direction, ctrl));
		};
		switch (key) {
		case "Left": arrow(-1); return true;
		case "Right": arrow(1); return true;
		case "Home": moveTo(0); return true;
		case "End": moveTo(this.value.length); return true;
		case "BackSpace": erase(-1); return true;
		case "Delete": erase(1); return true;
		}
		if (!ctrl || shift) return false;
		switch (key) {
		case "a": this.selectAll(); return true;
		case "c":
			if (this.selection) desktop.clipboard = this.selection;
			return true;
		case "x":
			if (this.selection) {
				desktop.clipboard = this.selection;
				this.insert("");
			}
			return true;
		case "v": this.insert(desktop.clipboard); return true;
		}
		return false;
	}
}
