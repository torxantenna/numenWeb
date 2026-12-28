// The imitation applications: which one is in front, the clipboard they share
// with Caster, and the keys Caster presses in them. It has no DOM, so the tests
// run it in Node.
//
// An application is a class whose instances have:
//
//   title          its window's title, which Caster's rules can match, or null
//                  if it has no window open
//   press(chord)   presses a key: { key, text, mods }, as caster_web.key_chords
//                  makes them. Returns whether it did anything.
//   pressAllKeys(chords)
//                  instead of press, if there is one: presses several, and may
//                  return a promise for when that's done
//
// and gets the desktop, for its clipboard (a string).
import { Chrome } from "./chrome/model.mjs";
import { GitBash } from "./gitbash/model.mjs";
import { VSCode } from "./vscode/model.mjs";

const MODELS = { chrome: Chrome, gitbash: GitBash, vscode: VSCode };

export class Desktop {
	// apps: apps.json's contents
	constructor(apps) {
		this.clipboard = "";
		this.focused = null; // the id of the application in front, if any
		this.apps = new Map(apps.map((app) => [app.id, { ...app, model: new MODELS[app.id](this) }]));
	}

	focus(id) {
		if (id !== null && !this.apps.has(id)) throw new Error(`no application ${id}`);
		this.focused = id;
	}

	get app() {
		return this.focused === null ? null : this.apps.get(this.focused);
	}

	// The window in front, as Dragonfly sees it.
	foreground() {
		const title = this.app?.model.title ?? null;
		return title === null ? { executable: "", title: "" } : { executable: this.app.executable, title };
	}

	// May return a promise, for when they've been pressed.
	press(chords) {
		const model = this.app?.model;
		if (model?.pressAllKeys) return model.pressAllKeys(chords);
		for (const chord of chords) model?.press(chord);
	}
}
