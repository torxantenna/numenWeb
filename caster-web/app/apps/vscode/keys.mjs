// Presses Caster's keys in VS Code's window, by sending the events that a
// keyboard would. Browsers act on real keys only, so what VS Code leaves to the
// browser (typing, editing its text boxes, and the clipboard) is done here.
import { TextField } from "../textfield.mjs";

// The keys, on a US keyboard: { key, code, keyCode }.
const NAMED = {
	Return: ["Enter", "Enter", 13], Escape: ["Escape", "Escape", 27], Tab: ["Tab", "Tab", 9],
	BackSpace: ["Backspace", "Backspace", 8], Delete: ["Delete", "Delete", 46], Insert: ["Insert", "Insert", 45],
	Up: ["ArrowUp", "ArrowUp", 38], Down: ["ArrowDown", "ArrowDown", 40],
	Left: ["ArrowLeft", "ArrowLeft", 37], Right: ["ArrowRight", "ArrowRight", 39],
	Home: ["Home", "Home", 36], End: ["End", "End", 35], Prior: ["PageUp", "PageUp", 33], Next: ["PageDown", "PageDown", 34],
};
const SYMBOLS = [
	["`~", "Backquote", 192], ["-_", "Minus", 189], ["=+", "Equal", 187], ["[{", "BracketLeft", 219],
	["]}", "BracketRight", 221], ["\\|", "Backslash", 220], [";:", "Semicolon", 186], ["'\"", "Quote", 222],
	[",<", "Comma", 188], [".>", "Period", 190], ["/?", "Slash", 191], ["  ", "Space", 32],
	...[..."0123456789"].map((d) => [d + ")!@#$%^&*("[d], `Digit${d}`, 48 + Number(d)]),
];

const MODIFIERS = [
	["Control", "ControlLeft", 17, "ctrlKey"], ["Shift", "ShiftLeft", 16, "shiftKey"],
	["Alt", "AltLeft", 18, "altKey"], ["Meta", "MetaLeft", 91, "metaKey"],
];

// The event's properties for a chord, or null for a key that isn't there.
function keyOf({ key, text, mods }) {
	const held = { ctrlKey: mods.includes("ctrl"), altKey: mods.includes("alt"), metaKey: mods.includes("super") };
	const shift = mods.includes("shift");
	if (!text) {
		const f = /^F(\d+)$/.exec(key);
		const named = f ? [key, key, 111 + Number(f[1])] : NAMED[key];
		return named ? { key: named[0], code: named[1], keyCode: named[2], shiftKey: shift, ...held } : null;
	}
	if (/^[a-z]$/i.test(key)) {
		const upper = key.toUpperCase();
		const shiftKey = shift || key === upper;
		return { key: shiftKey ? upper : key, code: `Key${upper}`, keyCode: upper.charCodeAt(0), shiftKey, ...held };
	}
	const symbol = SYMBOLS.find(([chars]) => chars.includes(key));
	if (!symbol) return { key, code: "", keyCode: 0, shiftKey: shift, ...held }; // not on the keyboard
	const [chars, code, keyCode] = symbol;
	const shiftKey = shift || key !== chars[0];
	return { key: shiftKey ? chars[1] : chars[0], code, keyCode, shiftKey, ...held };
}

const PAUSE = 40; // ms
const isTyping = ({ text, mods }) => text && !mods.some((m) => m !== "shift");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Presses one key. VS Code opens its boxes and fills their lists a moment after
// a key, so a command's key is held for a while: ctrl+Tab's list has to be there
// when ctrl goes up.
async function press(win, chord) {
	const key = keyOf(chord);
	if (!key) return;
	const { document } = win;
	const target = document.activeElement ?? document.body;
	const send = (type, { keyCode, ...init } = key) => {
		const event = new win.KeyboardEvent(type, { ...init, bubbles: true, cancelable: true, composed: true });
		Object.defineProperty(event, "keyCode", { value: keyCode });
		// The key may have moved the focus by the time it goes up.
		return (type === "keyup" ? document.activeElement ?? document.body : target).dispatchEvent(event);
	};
	// The modifiers go down before it and up after it: ctrl+Tab's list closes
	// when ctrl does.
	const held = MODIFIERS.filter(([, , , flag]) => key[flag]);
	const flags = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
	for (const [name, code, keyCode, flag] of held) {
		flags[flag] = true;
		send("keydown", { key: name, code, keyCode, ...flags });
	}
	const handled = !send("keydown");
	if (!handled) byDefault(win, target, chord);
	if (!isTyping(chord)) await sleep(PAUSE);
	send("keyup");
	for (const [name, code, keyCode, flag] of held.reverse()) {
		flags[flag] = false;
		send("keyup", { key: name, code, keyCode, ...flags });
	}
}

const shifted = (mods) => mods.length === 1 && mods[0] === "shift";
const controlled = (mods) => mods.length === 1 && mods[0] === "ctrl";

// What a browser does with a key that the page left to it.
function byDefault(win, target, chord) {
	const { document, host } = win;
	const { key, text, mods } = chord;
	const cut = (controlled(mods) && key === "x") || (shifted(mods) && key === "Delete");
	const copy = controlled(mods) && (key === "c" || key === "Insert");
	const paste = (controlled(mods) && key === "v") || (shifted(mods) && key === "Insert");
	if (cut || copy || paste) {
		const clipboardData = new win.DataTransfer();
		if (paste) clipboardData.setData("text/plain", host.clipboard);
		const event = new win.ClipboardEvent(cut ? "cut" : copy ? "copy" : "paste",
			{ clipboardData, bubbles: true, cancelable: true, composed: true });
		if (!target.dispatchEvent(event)) {
			if (!paste) host.clipboard = clipboardData.getData("text/plain").replaceAll("\r\n", "\n");
			return;
		}
		chord = { key: cut ? "x" : copy ? "c" : "v", text: true, mods: ["ctrl"] };
	}
	const editable = target.matches("input, textarea") && !target.readOnly && !target.disabled;
	if (!editable) return;
	// The editor's hidden text box: VS Code handles all but plain typing.
	if (target.classList.contains("inputarea")) {
		if (isTyping(chord)) document.execCommand("insertText", false, key);
		return;
	}
	const field = new TextField(target.value);
	field.anchor = target.selectionDirection === "backward" ? target.selectionEnd : target.selectionStart;
	field.caret = target.selectionDirection === "backward" ? target.selectionStart : target.selectionEnd;
	if (!field.press(chord, host)) return;
	const edited = field.value !== target.value;
	if (edited) target.value = field.value;
	target.setSelectionRange(field.start, field.end, field.caret < field.anchor ? "backward" : "forward");
	if (edited) target.dispatchEvent(new win.InputEvent("input", { bubbles: true }));
}

// Presses keys one after another, with a pause between typing and a command.
export async function pressAll(win, chords) {
	for (const [i, chord] of chords.entries()) {
		await press(win, chord);
		if (isTyping(chord) && i + 1 < chords.length && !isTyping(chords[i + 1])) await sleep(PAUSE);
	}
}
