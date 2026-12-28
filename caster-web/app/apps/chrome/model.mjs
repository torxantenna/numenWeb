// An imitation of Google Chrome: its windows, tabs and dialogs, and what its
// keyboard shortcuts (on Windows and Linux) do to them. No DOM: view.mjs draws
// it, and the tests check it.
//
// The menu is as Caster's rule expects it (alt+f, then letters), which isn't
// quite how every version of Chrome has it.
import { TextField } from "../textfield.mjs";
import { HOME, NEW_TAB, pageAt, resolve } from "./sites.mjs";

const ZOOMS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
const MODIFIERS = ["ctrl", "alt", "shift", "super"];

// The menu's entries: the letter that chooses one, and what it does. In "More
// tools", a letter only highlights an entry, and Return opens it.
const MENU = [
	{ key: "t", label: "New tab", run: (c) => c.newTab() },
	{ key: "n", label: "New window", run: (c) => c.newWindow() },
	{ key: "i", label: "New Incognito window", run: (c) => c.newWindow({ incognito: true }) },
	{ key: "h", label: "History", run: (c) => c.openOwnPage("chrome://history") },
	{ key: "d", label: "Downloads", run: (c) => c.openOwnPage("chrome://downloads") },
	{ key: "b", label: "Bookmarks", run: (c) => c.openOwnPage("chrome://bookmarks") },
	{ key: "f", label: "Find…", run: (c) => c.openFind() },
	{ key: "l", label: "More tools", submenu: true },
	{ key: "s", label: "Settings", run: (c) => c.openOwnPage("chrome://settings") },
];
const MORE_TOOLS = [
	{ key: "c", label: "Clear browsing data…", run: (c) => c.openOwnPage("chrome://settings/clearBrowserData") },
	{ key: "e", label: "Extensions", run: (c) => c.openOwnPage("chrome://extensions") },
	{ key: "t", label: "Task manager", run: (c) => c.openPanel({ kind: "tasks" }) },
	{ key: "d", label: "Developer tools", run: (c) => c.toggleDevTools() },
];

export class Chrome {
	constructor(desktop) {
		this.desktop = desktop;
		this.windows = []; // the last one is in front
		this.closed = []; // tabs and windows to reopen, the last closed last
		this.history = []; // { title, url }, oldest first
		this.bookmarks = [{ title: "Caster in your browser", url: HOME }]; // { title, url, folder }
		this.bookmarkBar = false;
		this.caretBrowsing = false;
		this.nextId = 1;
		this.open();
	}

	// Starts Chrome: a window with the home page.
	open() {
		this.windows.push(this.#window([this.#tab(HOME)]));
		this.focusPage();
	}

	get window() { return this.windows.at(-1) ?? null; }
	get tab() { return this.window?.tabs[this.window.active] ?? null; }
	get url() { return this.tab.entries[this.tab.at]; }
	get page() { return pageAt(this.url, this); }
	get pageText() { return this.page.blocks.map((b) => b.text).join("\n"); }

	get title() {
		if (!this.window) return null;
		return `${this.page.title} - Google Chrome${this.window.incognito ? " (Incognito)" : ""}`;
	}

	tabTitle(tab) { return pageAt(tab.entries[tab.at], this).title; }

	// --- Windows and tabs ---------------------------------------------------

	#tab(url) {
		this.#visited(url);
		return {
			id: this.nextId++, entries: [url], at: 0, zoom: 100, reloads: 0, scroll: 0,
			selection: null, // { start, end }, in pageText
			link: -1, // which of the page's links has the focus
			find: null, // { field, match }, while the find bar is open
			devTools: false,
		};
	}

	#window(tabs, incognito = false) {
		return {
			id: this.nextId++, tabs, active: 0, incognito, fullScreen: false,
			focus: "address", // or "bookmarks", "page", "find", "panel"
			address: new TextField(),
			panel: null, // an open menu or dialog, { kind, ... }
		};
	}

	#visited(url) {
		if (this.window?.incognito || /^(chrome|view-source):/.test(url)) return;
		this.history.push({ url, title: pageAt(url, this).title });
	}

	newWindow({ incognito = false } = {}) {
		this.windows.push(this.#window([this.#tab(NEW_TAB)], incognito));
	}

	// Opens a tab next to the others, in front. An address isn't typed over
	// until it's focused; a new tab's is, straight away.
	newTab(url = NEW_TAB) {
		this.window.tabs.push(this.#tab(url));
		this.selectTab(this.window.tabs.length - 1);
	}

	selectTab(index) {
		const w = this.window;
		if (index < 0 || index >= w.tabs.length) return;
		w.active = index;
		w.panel = null;
		if (this.url === NEW_TAB) this.focusAddress();
		else this.focusPage();
	}

	closeTab(index = this.window.active) {
		const w = this.window;
		if (w.tabs.length === 1) return this.closeWindow();
		const [tab] = w.tabs.splice(index, 1);
		if (!w.incognito) this.closed.push({ tab, index });
		this.selectTab(Math.min(index < w.active ? w.active - 1 : w.active, w.tabs.length - 1));
	}

	closeWindow() {
		const w = this.windows.pop();
		w.panel = null;
		if (!w.incognito) this.closed.push({ window: w });
	}

	reopen() {
		const last = this.closed.pop();
		if (!last) return;
		if (last.window) {
			this.windows.push(last.window);
		} else {
			this.window.tabs.splice(last.index, 0, last.tab);
			this.selectTab(Math.min(last.index, this.window.tabs.length - 1));
		}
	}

	raise(window) {
		this.windows.splice(this.windows.indexOf(window), 1);
		this.windows.push(window);
	}

	// --- Pages --------------------------------------------------------------

	#arrive() {
		Object.assign(this.tab, { scroll: 0, selection: null, link: -1, find: null });
		this.focusPage();
	}

	navigate(url) {
		const { tab } = this;
		tab.entries.splice(tab.at + 1, Infinity, url);
		tab.at++;
		this.#visited(url);
		this.#arrive();
	}

	go(steps) {
		const to = this.tab.at + steps;
		if (to < 0 || to >= this.tab.entries.length) return;
		this.tab.at = to;
		this.#arrive();
	}

	reload() {
		this.tab.reloads++;
		this.#arrive();
	}

	// Chrome's own pages open in a tab of their own: the one that has it
	// already, or this one if it's empty, or a new one.
	openOwnPage(url) {
		const existing = this.window.tabs.findIndex((t) => t.entries[t.at] === url);
		if (existing >= 0) this.selectTab(existing);
		else if (this.url === NEW_TAB) this.navigate(url);
		else this.newTab(url);
	}

	zoom(direction) {
		const at = ZOOMS.indexOf(this.tab.zoom) + direction;
		this.tab.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at))];
	}

	get links() { return this.page.blocks.filter((b) => b.type === "link"); }

	// --- The address bar, the find bar and other places to type ----------------

	focusAddress() {
		const w = this.window;
		w.panel = null;
		w.focus = "address";
		w.address.set(this.url === NEW_TAB ? "" : this.url);
		w.address.selectAll();
	}

	focusPage() {
		this.window.focus = "page";
		this.window.address.set(this.url === NEW_TAB ? "" : this.url);
	}

	openFind() {
		this.tab.find ??= { field: new TextField(), match: 0 };
		this.tab.find.field.selectAll();
		this.window.focus = "find";
	}

	// Where the find bar's text is in the page.
	get matches() {
		const wanted = this.tab.find?.field.value.toLowerCase();
		if (!wanted) return [];
		const text = this.pageText.toLowerCase();
		const found = [];
		for (let i = text.indexOf(wanted); i >= 0; i = text.indexOf(wanted, i + wanted.length)) {
			found.push({ start: i, end: i + wanted.length });
		}
		return found;
	}

	findNext(direction) {
		if (!this.tab.find?.field.value) return this.openFind();
		const n = this.matches.length;
		if (n) this.tab.find.match = (this.tab.find.match + direction + n) % n;
	}

	get selectedText() {
		const s = this.tab.selection;
		return s ? this.pageText.slice(s.start, s.end) : "";
	}

	openPanel(panel) {
		this.window.panel = panel;
		this.window.focus = "panel";
	}

	closePanel() {
		this.window.panel = null;
		this.focusPage();
	}

	toggleDevTools() { this.tab.devTools = !this.tab.devTools; }

	bookmark() {
		let mark = this.bookmarks.find((b) => b.url === this.url);
		if (!mark) this.bookmarks.push(mark = { title: this.page.title, url: this.url });
		const field = new TextField(mark.title);
		field.selectAll();
		this.openPanel({ kind: "bookmark", mark, field });
	}

	bookmarkAll() {
		const field = new TextField("New folder");
		field.selectAll();
		this.openPanel({ kind: "bookmarkAll", field });
	}

	removeBookmark(mark) {
		this.bookmarks = this.bookmarks.filter((b) => b !== mark);
		this.closePanel();
	}

	// The panel's main button.
	acceptPanel() {
		const { panel } = this.window;
		switch (panel.kind) {
		case "bookmark":
			panel.mark.title = panel.field.value;
			break;
		case "bookmarkAll":
			for (const t of this.window.tabs) {
				this.bookmarks.push({ title: this.tabTitle(t), url: t.entries[t.at], folder: panel.field.value });
			}
			break;
		case "caret":
			this.caretBrowsing = true;
			break;
		}
		this.closePanel();
	}

	menuEntries(panel) { return panel.submenu ? MORE_TOOLS : MENU; }

	chooseFromMenu(index) {
		const { panel } = this.window;
		const entry = this.menuEntries(panel)[index];
		if (!entry) return;
		if (entry.submenu) {
			Object.assign(panel, { submenu: true, item: -1 });
			return;
		}
		this.closePanel();
		entry.run(this);
	}

	// --- Keys ---------------------------------------------------------------

	press(chord) {
		if (!this.window) return false;
		if (this.window.panel?.kind === "menu") return this.#pressInMenu(chord);
		return this.#shortcut(chord) || this.#pressInFocus(chord);
	}

	#pressInMenu({ key, mods }) {
		const { panel } = this.window;
		const entries = this.menuEntries(panel);
		const n = entries.length;
		if (mods.length) {
			this.closePanel();
			return false;
		}
		switch (key) {
		case "Escape": this.closePanel(); return true;
		case "Down": panel.item = (panel.item + 1) % n; return true;
		case "Up": panel.item = (Math.max(panel.item, 0) + n - 1) % n; return true;
		case "Return": this.chooseFromMenu(panel.item); return true;
		}
		const index = entries.findIndex((e) => e.key === key.toLowerCase());
		if (index < 0) return false;
		if (panel.submenu) panel.item = index;
		else this.chooseFromMenu(index);
		return true;
	}

	#shortcut({ key, mods }) {
		const w = this.window;
		const name = [...MODIFIERS.filter((m) => mods.includes(m)), key.length === 1 ? key.toLowerCase() : key].join("+");
		if (/^ctrl\+[1-8]$/.test(name)) {
			this.selectTab(Number(key) - 1);
			return true;
		}
		const n = w.tabs.length;
		const actions = {
			"ctrl+n": () => this.newWindow(),
			"ctrl+shift+n": () => this.newWindow({ incognito: true }),
			"ctrl+t": () => this.newTab(),
			"ctrl+shift+t": () => this.reopen(),
			"ctrl+w": () => this.closeTab(),
			"ctrl+F4": () => this.closeTab(),
			"ctrl+shift+w": () => this.closeWindow(),
			"alt+F4": () => this.closeWindow(),
			"ctrl+Tab": () => this.selectTab((w.active + 1) % n),
			"ctrl+Next": () => this.selectTab((w.active + 1) % n),
			"ctrl+shift+Tab": () => this.selectTab((w.active + n - 1) % n),
			"ctrl+Prior": () => this.selectTab((w.active + n - 1) % n),
			"ctrl+9": () => this.selectTab(n - 1),
			"alt+Left": () => this.go(-1),
			"alt+Right": () => this.go(1),
			"alt+Home": () => this.navigate(HOME),
			"F5": () => this.reload(),
			"ctrl+r": () => this.reload(),
			"ctrl+F5": () => this.reload(),
			"ctrl+shift+r": () => this.reload(),
			"ctrl++": () => this.zoom(1),
			"ctrl+=": () => this.zoom(1),
			"ctrl+-": () => this.zoom(-1),
			"ctrl+0": () => { this.tab.zoom = 100; },
			"ctrl+f": () => this.openFind(),
			"ctrl+g": () => this.findNext(1),
			"F3": () => this.findNext(1),
			"ctrl+shift+g": () => this.findNext(-1),
			"shift+F3": () => this.findNext(-1),
			"ctrl+l": () => this.focusAddress(),
			"alt+d": () => this.focusAddress(),
			"F6": () => this.#switchFocus(),
			"ctrl+h": () => this.openOwnPage("chrome://history"),
			"ctrl+j": () => this.openOwnPage("chrome://downloads"),
			"ctrl+shift+o": () => this.openOwnPage("chrome://bookmarks"),
			"ctrl+shift+Delete": () => this.openOwnPage("chrome://settings/clearBrowserData"),
			"ctrl+u": () => this.newTab(`view-source:${this.url}`),
			"ctrl+d": () => this.bookmark(),
			"ctrl+shift+d": () => this.bookmarkAll(),
			"ctrl+shift+b": () => { this.bookmarkBar = !this.bookmarkBar; },
			"ctrl+shift+m": () => this.openPanel({ kind: "profile" }),
			"ctrl+shift+i": () => this.toggleDevTools(),
			"F12": () => this.toggleDevTools(),
			"F11": () => { w.fullScreen = !w.fullScreen; },
			"F7": () => {
				if (this.caretBrowsing) this.caretBrowsing = false;
				else this.openPanel({ kind: "caret" });
			},
			"shift+Escape": () => this.openPanel({ kind: "tasks" }),
			"alt+f": () => this.openPanel({ kind: "menu", submenu: false, item: -1 }),
			"alt+e": () => this.openPanel({ kind: "menu", submenu: false, item: -1 }),
		};
		if (!Object.hasOwn(actions, name)) return false;
		actions[name]();
		return true;
	}

	// Address bar, bookmark bar if it's shown, page, and round again.
	#switchFocus() {
		const w = this.window;
		if (w.focus === "address" && this.bookmarkBar) w.focus = "bookmarks";
		else if (w.focus === "address" || w.focus === "bookmarks") this.focusPage();
		else this.focusAddress();
	}

	#pressInFocus(chord) {
		const w = this.window;
		const plain = chord.mods.length === 0 ? chord.key : "";
		switch (w.focus) {
		case "address":
			if (plain === "Return") {
				if (w.address.value.trim()) this.navigate(resolve(w.address.value));
				return true;
			}
			if (plain === "Escape") {
				this.focusAddress();
				return true;
			}
			return w.address.press(chord, this.desktop);
		case "find": {
			const { find } = this.tab;
			if (chord.key === "Return") {
				this.findNext(chord.mods.includes("shift") ? -1 : 1);
				return true;
			}
			if (plain === "Escape") {
				this.tab.selection = this.matches[find.match] ?? null;
				this.tab.find = null;
				this.focusPage();
				return true;
			}
			const before = find.field.value;
			const handled = find.field.press(chord, this.desktop);
			if (find.field.value !== before) find.match = 0;
			return handled;
		}
		case "panel":
			if (plain === "Return") {
				this.acceptPanel();
				return true;
			}
			if (plain === "Escape") {
				this.closePanel();
				return true;
			}
			return w.panel.field?.press(chord, this.desktop) ?? false;
		case "page":
			return this.#pressInPage(chord);
		}
		return false;
	}

	#pressInPage({ key, mods }) {
		const { tab } = this;
		const name = [...MODIFIERS.filter((m) => mods.includes(m)), key].join("+");
		const scroll = (by) => { tab.scroll = Math.max(0, tab.scroll + by); };
		const focusLink = (direction) => {
			const n = this.links.length;
			if (n) tab.link = tab.link < 0 ? (direction > 0 ? 0 : n - 1) : (tab.link + direction + n) % n;
		};
		const actions = {
			"Down": () => scroll(40),
			"Up": () => scroll(-40),
			"Next": () => scroll(300),
			" ": () => scroll(300),
			"Prior": () => scroll(-300),
			"shift+ ": () => scroll(-300),
			"Home": () => { tab.scroll = 0; },
			"End": () => { tab.scroll = 1e6; }, // the view stops at the end
			"Tab": () => focusLink(1),
			"shift+Tab": () => focusLink(-1),
			"Return": () => { if (tab.link >= 0) this.navigate(this.links[tab.link].url); },
			"Escape": () => { tab.selection = null; },
			"ctrl+a": () => { tab.selection = { start: 0, end: this.pageText.length }; },
			"ctrl+c": () => { if (this.selectedText) this.desktop.clipboard = this.selectedText; },
		};
		if (!Object.hasOwn(actions, name)) return false;
		actions[name]();
		return true;
	}
}
