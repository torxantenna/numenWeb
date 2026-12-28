// Draws the imitation of Chrome (model.mjs) into an element, anew after each
// change, and passes clicks and typing to the model.
import { NEW_TAB } from "./sites.mjs";

// An element: el("div", { class: "x", onclick: f }, "text", child...).
function el(tag, props, ...children) {
	const e = document.createElement(tag);
	for (const [name, value] of Object.entries(props ?? {})) {
		if (value === undefined || value === null || value === false) continue;
		if (name.startsWith("on")) e.addEventListener(name.slice(2), value);
		else e.setAttribute(name, value === true ? "" : value);
	}
	e.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
	return e;
}

// The names Caster's keyboard uses for the keys that have others in browsers.
const KEYS = {
	ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", Enter: "Return",
	Backspace: "BackSpace", PageUp: "Prior", PageDown: "Next", Home: "Home", End: "End", Delete: "Delete", Escape: "Escape",
};

export class ChromeView {
	// onchange is called after a click or typing has changed the model.
	constructor(root, model, onchange) {
		this.root = root;
		this.model = model;
		this.onchange = onchange;
		root.classList.add("chrome");
		root.tabIndex = 0;
		root.addEventListener("keydown", (e) => this.#type(e));
		this.render();
	}

	// Typing on a real keyboard. Shortcuts are left to the real browser.
	#type(e) {
		if (e.target !== this.root || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
		const text = [...e.key].length === 1;
		if (!text && !Object.hasOwn(KEYS, e.key)) return;
		e.preventDefault();
		this.#change(() => this.model.press({
			key: text ? e.key : KEYS[e.key], text, mods: e.shiftKey && !text ? ["shift"] : [],
		}));
	}

	#change(f) {
		f();
		this.render();
		this.onchange();
	}

	#button(props, label, action) {
		return el("button", { type: "button", ...props, onclick: () => this.#change(action) }, label);
	}

	render() {
		const { model, root } = this;
		const hadFocus = root.contains(document.activeElement);
		const w = model.window;
		root.classList.toggle("incognito", !!w?.incognito);
		if (!w) {
			root.replaceChildren(el("div", { class: "c-closed" }, el("p", null, "Chrome is closed."),
				this.#button({ class: "c-main" }, "Open Chrome", () => model.open())));
		} else {
			root.replaceChildren(...[
				this.#otherWindows(),
				w.fullScreen ? null : this.#tabStrip(),
				w.fullScreen ? null : this.#toolbar(),
				model.bookmarkBar && !w.fullScreen ? this.#bookmarkBar() : null,
				this.#body(),
			].filter(Boolean));
			const page = root.querySelector(".c-page");
			page.scrollTop = model.tab.scroll;
			root.querySelector(".c-link.focused, mark.current")?.scrollIntoView({ block: "nearest" });
			model.tab.scroll = page.scrollTop;
			page.addEventListener("scroll", () => { model.tab.scroll = page.scrollTop; });
		}
		if (hadFocus) root.focus({ preventScroll: true });
	}

	#otherWindows() {
		const { model } = this;
		if (model.windows.length < 2) return null;
		return el("div", { class: "c-windows" }, `${model.windows.length} windows. Behind this one: `,
			...model.windows.slice(0, -1).map((w) => this.#button({ class: "c-window" },
				model.tabTitle(w.tabs[w.active]) + (w.incognito ? " (Incognito)" : ""), () => model.raise(w))));
	}

	#tabStrip() {
		const { model } = this;
		const w = model.window;
		return el("div", { class: "c-tabs" },
			...w.tabs.map((tab, i) => el("div", { class: `c-tab${i === w.active ? " active" : ""}` },
				this.#button({ class: "c-tab-title", title: model.tabTitle(tab), "aria-current": i === w.active },
					model.tabTitle(tab), () => model.selectTab(i)),
				this.#button({ class: "c-icon", "aria-label": `Close ${model.tabTitle(tab)}` }, "×", () => model.closeTab(i)))),
			this.#button({ class: "c-icon", "aria-label": "New tab" }, "+", () => model.newTab()));
	}

	#toolbar() {
		const { model } = this;
		const { tab, window: w } = model;
		const icon = (label, text, action, disabled) =>
			this.#button({ class: "c-icon", "aria-label": label, title: label, disabled }, text, action);
		return el("div", { class: "c-toolbar" },
			icon("Back", "←", () => model.go(-1), tab.at === 0),
			icon("Forward", "→", () => model.go(1), tab.at === tab.entries.length - 1),
			icon("Reload", "↻", () => model.reload()),
			this.#field(w.address, w.focus === "address", "Address bar", "Search or type an address", () => model.focusAddress()),
			icon("Bookmark this page", model.bookmarks.some((b) => b.url === model.url) ? "★" : "☆", () => model.bookmark()),
			icon("Profile", "☺", () => model.openPanel({ kind: "profile" })),
			icon("Menu", "⋮", () => (w.panel?.kind === "menu" ? model.closePanel()
				: model.openPanel({ kind: "menu", submenu: false, item: -1 }))));
	}

	// A text field, with its caret or selection if it has the focus.
	#field(field, focused, label, placeholder, focus) {
		const { value, start, end } = field;
		const content = focused
			? [value.slice(0, start), start === end ? el("span", { class: "c-caret" }) : el("mark", null, value.slice(start, end)),
				value.slice(end)]
			: [value];
		if (!value) content.push(el("span", { class: "c-placeholder" }, placeholder));
		return el("div", {
			class: `c-field${focused ? " focused" : ""}`, role: "textbox", "aria-label": label,
			onclick: () => { if (!focused) this.#change(focus); },
		}, ...content);
	}

	#bookmarkBar() {
		const { model } = this;
		return el("div", { class: `c-bookmarks${model.window.focus === "bookmarks" ? " focused" : ""}` },
			...model.bookmarks.map((b) => this.#button({ class: "c-bookmark" }, `★ ${b.title}`, () => model.navigate(b.url))));
	}

	#body() {
		const { model } = this;
		const { tab, window: w } = model;
		return el("div", { class: "c-body" },
			w.fullScreen && el("div", { class: "c-toast" }, "Full screen. Say “full screen” again to leave it. ",
				this.#button({ class: "c-plain" }, "Leave", () => { w.fullScreen = false; })),
			this.#page(),
			tab.devTools && el("div", { class: "c-devtools" }, el("b", null, "Developer tools"),
				el("pre", null, `document.title\n"${model.page.title}"\nlocation.href\n"${model.url}"`)),
			tab.zoom !== 100 && el("div", { class: "c-zoom" }, `Zoom: ${tab.zoom}%`),
			tab.find && this.#findBar(),
			w.panel && this.#panel(w.panel));
	}

	#page() {
		const { model } = this;
		const { tab, page } = model;
		const marks = model.matches.map((m, i) => ({ ...m, class: i === tab.find.match ? "current" : "found" }));
		if (tab.selection) marks.push({ ...tab.selection, class: "selected" });
		let start = 0;
		let link = 0;
		const blocks = page.blocks.map(({ type, text, url }) => {
			const content = marked(text, start, marks);
			const props = { "data-start": start };
			start += text.length + 1;
			if (type !== "link") return el(type, props, ...content);
			const focused = link++ === tab.link;
			return el("p", null, el("span", { ...props, class: `c-link${focused ? " focused" : ""}`, role: "link", "data-url": url }, ...content));
		});
		// The key restarts the reload animation.
		return el("div", {
			class: `c-page${page.source ? " source" : ""}${tab.reloads ? ` reloaded-${tab.reloads % 2}` : ""}`,
			onclick: (e) => this.#clickPage(e),
		}, el("div", { style: `font-size: ${tab.zoom}%` },
			model.url === NEW_TAB && el("p", { class: "c-newtab" }, model.window.incognito ? "You've gone Incognito" : "New Tab"),
			...blocks,
			tab.reloads > 0 && el("p", { class: "c-note" }, `Reloaded ${tab.reloads === 1 ? "once" : `${tab.reloads} times`}.`)));
	}

	// A click in the page: the end of selecting text, or on a link, or neither.
	#clickPage(e) {
		const { model } = this;
		const selection = getSelection();
		if (!selection.isCollapsed) {
			const range = selection.getRangeAt(0);
			const start = offsetIn(range.startContainer, range.startOffset);
			const end = offsetIn(range.endContainer, range.endOffset);
			if (start === null || end === null || start >= end) return;
			selection.removeAllRanges();
			this.#change(() => {
				model.focusPage();
				model.tab.selection = { start, end };
			});
			return;
		}
		const url = e.target.closest("[data-url]")?.dataset.url;
		if (url) this.#change(() => model.navigate(url));
		else if (model.tab.selection || model.window.focus !== "page") {
			this.#change(() => {
				model.tab.selection = null;
				model.focusPage();
			});
		}
	}

	#findBar() {
		const { model } = this;
		const { find } = model.tab;
		const n = model.matches.length;
		return el("div", { class: "c-find" },
			this.#field(find.field, model.window.focus === "find", "Find in page", "Find in page", () => model.openFind()),
			el("span", null, find.field.value ? `${n ? find.match + 1 : 0}/${n}` : ""),
			this.#button({ class: "c-icon", "aria-label": "Previous" }, "↑", () => model.findNext(-1)),
			this.#button({ class: "c-icon", "aria-label": "Next" }, "↓", () => model.findNext(1)),
			this.#button({ class: "c-icon", "aria-label": "Close" }, "×", () => { model.tab.find = null; model.focusPage(); }));
	}

	#panel(panel) {
		const { model } = this;
		const close = this.#button({ class: "c-plain" }, "Close", () => model.closePanel());
		const dialog = (title, main, other, ...content) => el("div", { class: `c-dialog c-${panel.kind}`, role: "group", "aria-label": title },
			el("b", null, title), ...content, el("div", { class: "c-buttons" },
				main && this.#button({ class: "c-main" }, main, () => model.acceptPanel()),
				other));
		const name = () => this.#field(panel.field, true, "Name", "Name", () => {});
		switch (panel.kind) {
		case "menu":
			return el("div", { class: "c-dialog c-menu", role: "group", "aria-label": "Menu" },
				...model.menuEntries(panel).map((entry, i) => this.#button({ class: i === panel.item ? "chosen" : null },
					entry.submenu ? `${entry.label} ▸` : entry.label, () => model.chooseFromMenu(i))));
		case "bookmark": return dialog("Bookmark added", "Done",
			this.#button({ class: "c-plain" }, "Remove", () => model.removeBookmark(panel.mark)), name());
		case "bookmarkAll": return dialog(`Bookmark all ${model.window.tabs.length} tabs`, "Save", close, name());
		case "caret":
			return dialog("Turn on caret browsing?", "Turn on", close, el("p", null, "This puts a movable cursor in web pages."));
		case "profile": return dialog("Profiles", null, close, el("p", null, "You"), el("p", null, "Guest"));
		case "tasks":
			return dialog("Task manager", null, close, el("p", null, "Browser"),
				...model.windows.flatMap((w) => w.tabs).map((t) => el("p", null, `Tab: ${model.tabTitle(t)}`)));
		}
		return null;
	}
}

// Splits text, which starts at `start` in the page's, where a mark begins or
// ends, and wraps the marked parts.
function marked(text, start, marks) {
	const here = marks.map((m) => ({ ...m, start: m.start - start, end: m.end - start })).filter((m) => m.end > 0 && m.start < text.length);
	const cuts = [...new Set([0, text.length, ...here.flatMap((m) => [Math.max(0, m.start), Math.min(text.length, m.end)])])]
		.sort((a, b) => a - b);
	return cuts.slice(0, -1).map((from, i) => {
		const part = text.slice(from, cuts[i + 1]);
		const classes = here.filter((m) => m.start <= from && m.end > from).map((m) => m.class);
		return classes.length ? el("mark", { class: classes.join(" ") }, part) : part;
	});
}

// Where a point in the page's DOM is in its text, or null if it isn't in it.
function offsetIn(node, offset) {
	const block = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement).closest("[data-start]");
	if (!block) return null;
	const range = document.createRange();
	range.setStart(block, 0);
	range.setEnd(node, offset);
	return Number(block.dataset.start) + range.toString().length;
}
