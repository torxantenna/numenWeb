// What each command in Caster's two rules for VS Code should do in it.
// test/coverage.mjs says each phrase to Caster, and this presses its keys in
// VS Code (app/apps/vscode/frame.html) in headless Chromium, newly loaded for
// each, with greeter.js open and the caret at its start. The files are in
// app/apps/vscode/files/main.js.
//
// - say, shared, note: as in chrome.mjs.
// - prepare(p): prepares VS Code, without Caster.
// - check(p, s): what must become true. s is what VS Code has open, as
//   vscode-probe/main.js describes it.
//
// p.run(command, ...args) runs one of VS Code's own commands or the probe's,
// p.page is Playwright's page, and p.dom(f, ...args) runs f in it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { serve } from "../server.mjs";

const { equal, ok, deepEqual, match } = assert;
const root = path.join(import.meta.dirname, "../..");
const PAGES = 4;

// The checks take a while, and don't need Caster: test/coverage.mjs lets them
// go on while it says the next phrases.
export const parallel = true;

// The browser, once: { context, url }.
let started = null;
let context = null;
let server = null;
let profile = null;

async function start() {
	const { chromium } = createRequire(import.meta.url)("playwright");
	server = await serve({
		"": path.join(root, "app"),
		// VS Code from npm's package itself, not jsDelivr's copy.
		"vscode/": path.join(root, "node_modules/vscode-web/dist"),
		"vscode/base.js": path.join(import.meta.dirname, "vscode-base.js"),
		"probe/": path.join(import.meta.dirname, "vscode-probe"),
	}, { cache: true });
	// With a directory, the browser keeps VS Code's compiled code for the next
	// load, which makes that several times faster.
	profile = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-checks-"));
	context = await chromium.launchPersistentContext(profile, { viewport: { width: 1200, height: 700 } });
	await context.addInitScript(() => { window.extraExtensions = ["/probe"]; });
	return { context, url: `http://127.0.0.1:${server.address().port}/apps/vscode/frame.html` };
}

export async function tearDown() {
	await context?.close();
	server?.close();
	if (profile) fs.rmSync(profile, { recursive: true, force: true });
}

// Waits for a promise, but not for ever.
const within = (ms, promise) => new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error("VS Code didn't answer")), ms);
	promise.then(resolve, reject).finally(() => clearTimeout(timer));
});

// Runs f with a new VS Code, when one of the PAGES is free.
let free = PAGES;
const queue = [];
async function withVSCode(f) {
	if (free > 0) free--;
	else await new Promise((resolve) => queue.push(resolve));
	let page;
	const use = async () => {
		const { context, url } = await (started ??= start());
		page = await context.newPage();
		await page.goto(url);
		await page.evaluate(async () => {
			window.commands = await window.ready;
			window.keys = await import("/apps/vscode/keys.mjs");
		});
		const run = (...args) => page.evaluate((a) => window.commands.executeCommand(...a), args);
		const p = { page, run, dom: (g, ...args) => page.evaluate(g, ...args), state: () => run("probe.state") };
		await eventually(async () => equal((await p.state()).file, "greeter.js"));
		return f(p);
	};
	try {
		return await within(40000, use());
	} finally {
		await page?.close();
		if (queue.length) queue.shift()();
		else free++;
	}
}

async function eventually(check) {
	for (const end = Date.now() + 15000; ; await new Promise((resolve) => setTimeout(resolve, 50))) {
		try {
			return await check();
		} catch (err) {
			if (Date.now() > end) throw err;
		}
	}
}

const line = (s, n) => s.text.split("\n")[n - 1];
const select = (...selections) => (p) => p.run("probe.select", ...selections);
const selected = (...expected) => (p, s) => deepEqual(s.selections, expected);
const opened = (file) => (p, s) => equal(s.file, file);
const tab = (label) => (p, s) => equal(s.groups.find((g) => g.active).tab, label);
const inOrder = (...steps) => async (p) => { for (const step of steps) await step(p); };
const open = (...files) => async (p) => { for (const file of files) await p.run("probe.open", file); };
const run = (...args) => (p) => p.run(...args);
const press = (...keys) => async (p) => {
	for (const key of keys) {
		await p.page.keyboard.press(key);
		await p.page.waitForTimeout(150);
	}
};

// Whether something matching a selector can be seen, and its text or, for a text
// box, what's in it.
const visible = (p, selector) => p.dom((sel) => [...document.querySelectorAll(sel)].some((e) => e.checkVisibility() && e.getBoundingClientRect().height > 0), selector);
const text = (p, selector) => p.dom((sel) => {
	const e = [...document.querySelectorAll(sel)].find((x) => x.checkVisibility());
	return e ? (e.value ?? e.innerText).replaceAll("\u00a0", " ") : null;
}, selector);
const sees = (selector) => async (p) => ok(await visible(p, selector), `no ${selector}`);
const reads = (selector, pattern) => async (p) => match(await text(p, selector) ?? "", pattern);

const QUICK = ".quick-input-widget input";
const RESULTS = ".quick-input-list .monaco-list-rows";
const SIDEBAR = ".part.sidebar .composite.title";
const FIND = ".find-widget.visible";
const PEEK = ".peekview-widget";
const quick = (typed, results) => async (p) => {
	equal(await text(p, QUICK), typed);
	if (results) match(await text(p, RESULTS) ?? "", results);
};
const sidebar = (title) => reads(SIDEBAR, new RegExp(`^${title}`, "i"));
const panel = (name) => async (p) => {
	equal(await p.dom(() => document.querySelector(".part.panel .action-item.checked")?.innerText.trim().toLowerCase()), name);
};
const findFor = (query) => inOrder(press("Control+f"), async (p) => {
	await p.page.keyboard.type(query);
	await eventually(async () => match(await text(p, `${FIND} .matchesCount`), / of /));
});
const findOption = (title) => async (p) => {
	equal(await p.dom((t) => document.querySelector(`.find-widget [aria-label^="${t}"]`)?.getAttribute("aria-checked"), title), "true");
};
// The first lines hidden by folding.
const hidden = (s) => s.visible.slice(0, -1).map(([, end]) => end);
const split = run("workbench.action.splitEditor");
const activeGroup = (n) => (p, s) => equal(s.groups.findIndex((g) => g.active), n);
// The tab in front in each pane, from left to right.
const panes = (...labels) => async (p) => deepEqual(await p.dom(() => [...document.querySelectorAll(".editor-group-container")]
	.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
	.map((e) => e.querySelector(".tab.active").getAttribute("aria-label").split(",")[0])), labels);
const errorAt = (n) => (p, s) => match(s.selections[0], new RegExp(`^${n}:`));

const TABS = open("greeter.js", "shout.js", "README.md", "broken.js");

const commands = {
	// VSCodeCcrRule
	"scroll up [<n>]": {
		say: ["scroll up two"],
		prepare: run("editorScroll", { to: "down", by: "line", value: 5 }),
		check: (p, s) => equal(s.visible[0][0], 4),
	},
	"scroll down [<n>]": { say: ["scroll down three"], check: (p, s) => equal(s.visible[0][0], 4) },
	"scroll page up [<n>]": {
		say: ["scroll page up"],
		prepare: run("editorScroll", { to: "down", by: "line", value: 12 }),
		check: (p, s) => equal(s.visible[0][0], 1),
	},
	"scroll page down [<n>]": { say: ["scroll page down"], check: (p, s) => ok(s.visible[0][0] > 10) },
	"comment [line]": {
		say: ["comment line", "comment"], prepare: select([6, 1]), check: (p, s) => equal(line(s, 6), "\t// return shout(greeting);"),
	},
	"block comment": {
		say: ["block comment"], prepare: select([6, 2, 6, 8]), check: (p, s) => equal(line(s, 6), "\t/* return */ shout(greeting);"),
	},
	"cursor above [<n>]": { say: ["cursor above two"], prepare: select([6, 1]), check: (p, s) => equal(s.selections.length, 3) },
	"cursor below [<n>]": { say: ["cursor below two"], prepare: select([6, 1]), check: selected("6:1", "7:1", "8:1") },
	"tall cursor up": { say: ["tall cursor up"], prepare: select([6, 1]), check: (p, s) => equal(s.selections.length, 6) },
	"tall cursor down": { say: ["tall cursor down"], prepare: select([6, 1]), check: (p, s) => ok(s.selections.length > 9) },
	"remove cursor": {
		say: ["remove cursor"], prepare: select([6, 1], [7, 1], [8, 1]), check: (p, s) => equal(s.selections.length, 2),
		note: "Leaves two cursors, however many there were.",
	},
	"expand  [<n>]": { say: ["expand two"], prepare: select([6, 10]), check: selected("6:9-6:24") },
	"shrink  [<n>]": {
		say: ["shrink"],
		prepare: inOrder(select([6, 10]), run("editor.action.smartSelect.expand"), run("editor.action.smartSelect.expand")),
		check: selected("6:9-6:14"),
	},
	"all current word": { say: ["all current word"], prepare: select([11, 14]), check: (p, s) => ok(s.selections.length >= 2) },
	"select next [<n>]": { say: ["select next"], prepare: select([5, 10]), check: selected("6:15-6:23") },
	"select prior [<n>]": { say: ["select prior"], prepare: select([6, 16]), check: selected("5:8-5:16") },
	"cursor all": { say: ["cursor all"], prepare: select([5, 8, 5, 16]), check: (p, s) => equal(s.selections.length, 2) },
	"next cursor [<n>]": { say: ["next cursor two"], prepare: select([5, 9]), check: selected("5:8-5:16", "6:15-6:23") },
	"skip next cursor [<n>]": { say: ["skip next cursor"], prepare: select([5, 8, 5, 16]), check: selected("6:15-6:23") },
	"indent [<n>]": { say: ["indent"], prepare: select([9, 1]), check: (p, s) => equal(line(s, 9), "\tfunction main() {") },
	"(unindent|out dent) [<n>]": {
		say: ["out dent", "unindent"], prepare: select([6, 1]), check: (p, s) => equal(line(s, 6), "return shout(greeting);"),
	},
	"hard delete [<n>]": {
		say: ["hard delete"], prepare: select([3, 4]), check: (p, s) => equal(line(s, 3), "export function greet(name) {"),
	},
	"copy line up [<n>]": {
		say: ["copy line up"], prepare: select([6, 1]),
		check: (p, s) => { equal(line(s, 6), line(s, 7)); deepEqual(s.selections, ["6:1"]); },
	},
	"copy line down [<n>]": {
		say: ["copy line down"], prepare: select([6, 1]),
		check: (p, s) => { equal(line(s, 6), line(s, 7)); deepEqual(s.selections, ["7:1"]); },
	},
	"switch line down [<n>]": { say: ["switch line down two"], prepare: select([1, 1]), check: (p, s) => match(line(s, 3), /^import/) },
	"switch line up [<n>]": { say: ["switch line up two"], prepare: select([3, 1]), check: (p, s) => match(line(s, 1), /^\/\/ Says/) },
	"match bracket": { say: ["match bracket"], prepare: select([4, 29]), check: selected("7:1") },

	// VSCodeNonCcrRule
	"[(go to | jump | jump to)] line <n>": {
		say: ["line six", "go to line six", "jump line six", "jump to line six"], check: selected("6:1"),
	},
	"<action> [line] <ln1> [by <ln2>]": {
		say: ["cut line five by six"],
		check: async (p, s) => {
			equal(line(s, 5), "}");
			match(await p.dom(() => window.host.clipboard), /greeting = .*\n.*return shout/);
		},
	},
	"go back [<n>]": { say: ["go back"], prepare: open("shout.js"), check: opened("greeter.js") },
	"go forward [<n>]": {
		say: ["go forward"], prepare: inOrder(open("shout.js"), run("workbench.action.navigateBack")), check: opened("shout.js"),
	},
	"[toggle] full screen": { say: ["toggle full screen", "full screen"], check: async (p) => ok(await p.dom(() => document.fullscreen)) },
	"toggle orientation": {
		say: ["toggle orientation"],
		prepare: split,
		check: async (p) => {
			const lefts = await p.dom(() => [...document.querySelectorAll(".editor-group-container")].map((e) => e.getBoundingClientRect().left));
			equal(lefts.length, 2);
			equal(lefts[0], lefts[1]);
		},
	},
	"sidebar": { say: ["sidebar"], check: async (p) => ok(!await visible(p, ".part.sidebar")) },
	"explorer": { say: ["explorer"], prepare: run("workbench.view.search"), check: sidebar("explorer") },
	"source control": { say: ["source control"], check: sidebar("source control") },
	"keyboard shortcuts": { say: ["keyboard shortcuts"], check: tab("Keyboard Shortcuts") },
	"key mappings": { say: ["key mappings"], check: tab("Keyboard Shortcuts") },
	"settings": { say: ["settings"], check: tab("Settings") },
	"extensions": { say: ["extensions"], check: sidebar("extensions") },
	"search details": {
		say: ["search details"], prepare: run("workbench.view.search"), check: sees(".search-view .query-details.more"),
	},
	"output panel": { say: ["output panel"], check: panel("output") },
	"Zen mode": { say: ["Zen mode"], check: async (p) => ok(!await visible(p, ".part.sidebar") && !await visible(p, ".part.activitybar")) },
	"copy path": { say: ["copy path"], check: async (p) => match(await p.dom(() => window.host.clipboard), /project.greeter\.js$/) },
	"[open] command palette [<text>]": {
		say: ["command palette join lines", "open command palette join lines"], check: quick(">join lines", /Join Lines/),
	},
	"(open file | go to [tab]) [<text>]": {
		say: ["open file shout", "go to tab shout", "go to shout"], check: quick("shout", /shout\.js/),
	},
	"open project [<text>]": { say: ["open project hello"], check: quick("hello") },
	"open dialogue": { say: ["open dialogue"], check: quick("/project/", /shout\.js/) },
	"Save and close": {
		say: ["Save and close"],
		prepare: inOrder(open("greeter.js", "shout.js"), run("probe.edit", "X")),
		check: (p, s) => { deepEqual(s.groups[0].tabs, ["greeter.js"]); deepEqual(s.dirty, []); },
	},
	"new file": { say: ["new file"], check: tab("Untitled-1") },
	"close editor": { say: ["close editor"], check: (p, s) => deepEqual(s.groups[0].tabs, []) },
	"save as": { say: ["save as"], check: quick("/project/greeter.js") },
	"save all": {
		say: ["save all"],
		prepare: inOrder(open("greeter.js"), run("probe.edit", "X"), open("shout.js"), run("probe.edit", "X"), async (p) => {
			equal((await p.state()).dirty.length, 2);
		}),
		check: (p, s) => deepEqual(s.dirty, []),
	},
	"next tab [<n>]": {
		shared: ["next tab two"], prepare: inOrder(TABS, open("greeter.js")), check: tab("README.md"),
	},
	"previous tab [<n>]": { say: ["previous tab two"], prepare: TABS, check: tab("shout.js") },
	"close tab [<n>]": { shared: ["close tab two"], prepare: TABS, check: (p, s) => deepEqual(s.groups[0].tabs, ["greeter.js", "shout.js"]) },
	"(recent | R) tab [<n>]": { say: ["recent tab", "R tab"], prepare: TABS, check: tab("README.md") },
	"reopen tab [<n>]": {
		say: ["reopen tab two"],
		prepare: inOrder(TABS, run("workbench.action.closeActiveEditor"), run("workbench.action.closeActiveEditor")),
		check: (p, s) => equal(s.groups[0].tabs.length, 4),
	},
	"Exit preview": { say: ["Exit preview"], check: (p, s) => { deepEqual(s.groups[0].preview, []); match(s.text, /^import/); } },
	"keep [preview] open": { say: ["keep preview open", "keep open"], check: (p, s) => deepEqual(s.groups[0].preview, []) },
	"(search | find)": { say: ["search"], shared: ["find"], check: sees(FIND) },
	"replace": { shared: ["replace"], check: sees(`${FIND}.replaceToggled`) },
	"find in files": { say: ["find in files"], check: sidebar("search") },
	"replace in files": { say: ["replace in files"], check: sees(".search-view .replace-container:not(.disabled) textarea") },
	"next find": { say: ["next find"], prepare: findFor("greet("), check: selected("12:15-12:21") },
	"(prior | previous) find": { say: ["prior find", "previous find"], prepare: findFor("names"), check: selected("11:21-11:26") },
	"select all occurrences": {
		say: ["select all occurrences"], prepare: findFor("names"), check: (p, s) => equal(s.selections.length, 2),
	},
	"toggle case sensitive": { say: ["toggle case sensitive"], prepare: press("Control+f"), check: findOption("Match Case") },
	"toggle regex": { say: ["toggle regex"], prepare: press("Control+f"), check: findOption("Use Regular Expression") },
	"toggle whole word": { say: ["toggle whole word"], prepare: press("Control+f"), check: findOption("Match Whole Word") },
	"(find | jump [to]) next <text>": {
		say: ["find next names", "jump next names", "jump to next names"], check: selected("10:8-10:13"),
	},
	"show all symbols": { say: ["show all symbols"], prepare: select([2, 1]), check: quick("#") },
	"go to symbol": { say: ["go to symbol"], check: quick("@", /greet/) },
	"split editor": { say: ["split editor"], check: (p, s) => deepEqual(s.groups.map((g) => g.tab), ["greeter.js", "greeter.js"]) },
	"next pane": {
		say: ["next pane"], prepare: inOrder(split, run("workbench.action.focusFirstEditorGroup")), check: activeGroup(1),
	},
	"(prior | previous | un) pane": { say: ["prior pane", "previous pane", "un pane"], prepare: split, check: activeGroup(0) },
	"move tab left": {
		say: ["move tab left"],
		prepare: inOrder(split, open("shout.js")),
		check: (p, s) => deepEqual(s.groups.map((g) => g.tabs), [["greeter.js", "shout.js"], ["greeter.js"]]),
	},
	"move tab right": {
		say: ["move tab right"],
		prepare: TABS,
		check: (p, s) => deepEqual(s.groups.map((g) => g.tab), ["README.md", "broken.js"]),
	},
	"shift group left": {
		say: ["shift group left"], prepare: inOrder(split, open("shout.js")), check: panes("shout.js", "greeter.js"),
	},
	"shift group right": {
		say: ["shift group right"],
		prepare: inOrder(split, open("shout.js"), run("workbench.action.focusFirstEditorGroup")),
		check: panes("shout.js", "greeter.js"),
	},
	"go to definition": { say: ["go to definition"], prepare: select([12, 16]), check: selected("4:17") },
	"peak definition": { say: ["peak definition"], prepare: select([12, 16]), check: sees(PEEK) },
	"trigger parameter hints": { say: ["trigger parameter hints"], prepare: select([12, 21]), check: sees(".parameter-hints-widget.visible") },
	"format (that | selection)": {
		say: ["format that", "format selection"],
		prepare: inOrder(select([6, 2]), run("probe.edit", "     "), select([6, 1, 6, 20])),
		check: (p, s) => equal(line(s, 6).trimStart(), "return shout(greeting);") ?? equal(line(s, 6).length, 24),
	},
	"format (doc | document)": {
		say: ["format doc", "format document"],
		prepare: inOrder(select([6, 2]), run("probe.edit", "     ")),
		check: (p, s) => equal(line(s, 6).length, 24),
	},
	"(definition to side | side def)": {
		say: ["definition to side", "side def"],
		prepare: select([12, 16]),
		check: (p, s) => { equal(s.groups.length, 2); deepEqual(s.selections, ["4:17"]); },
	},
	"show references": { say: ["show references"], prepare: inOrder(open("shout.js"), select([2, 24])), check: sees(PEEK) },
	"rename symbol": { say: ["rename symbol"], prepare: select([5, 10]), check: sees(".rename-box") },
	"(trim white)": {
		say: ["trim white"],
		prepare: inOrder(select([6, 25]), run("probe.edit", "   ")),
		check: (p, s) => equal(line(s, 6), "\treturn shout(greeting);"),
	},
	"change file language": { say: ["change file language"], check: quick("", /Auto Detect/) },
	"debug": { say: ["debug"], check: sidebar("run and debug") },
	"[toggle] breakpoint": {
		say: ["toggle breakpoint", "breakpoint"], prepare: select([6, 1]), check: (p, s) => deepEqual(s.breakpoints, [6]),
	},
	"(show hover|mouse hover|hover mouse)": {
		say: ["show hover", "mouse hover", "hover mouse"], prepare: select([12, 16]), check: reads(".monaco-hover", /greet\(name/),
	},
	"[show] problems [panel]": { say: ["show problems panel", "problems"], check: panel("problems") },
	"next error": {
		say: ["next error"],
		prepare: inOrder(open("broken.js"), async (p) => eventually(async () => ok((await p.state()).errors.length >= 2))),
		check: errorAt(2),
	},
	"(prior | previous) error": {
		say: ["prior error", "previous error"],
		prepare: inOrder(open("broken.js"), async (p) => eventually(async () => ok((await p.state()).errors.length >= 2)), select([4, 1])),
		check: errorAt(3),
	},
	"toggle tab moves focus": { say: ["toggle tab moves focus"], check: reads(".part.statusbar", /Tab Moves Focus/) },
	"(fold | collapse) region": { say: ["fold region", "collapse region"], prepare: select([5, 1]), check: (p, s) => deepEqual(hidden(s), [4]) },
	"(unfold | uncollapse) region": {
		say: ["unfold region", "uncollapse region"],
		prepare: inOrder(select([4, 1]), run("editor.fold"), async (p) => eventually(async () => deepEqual(hidden(await p.state()), [4]))),
		check: (p, s) => deepEqual(hidden(s), []),
	},
	"(fold | collapse) [all] subregions": {
		say: ["fold all subregions", "collapse subregions"], prepare: select([9, 1]), check: (p, s) => deepEqual(hidden(s), [9]),
	},
	"(unfold | uncollapse) [all] subregions": {
		say: ["unfold all subregions", "uncollapse subregions"],
		prepare: inOrder(select([9, 1]), run("editor.foldRecursively"), async (p) => eventually(async () => deepEqual(hidden(await p.state()), [9]))),
		check: (p, s) => deepEqual(hidden(s), []),
	},
	"(fold | collapse) [all] regions": {
		say: ["fold all regions", "collapse regions"], check: (p, s) => deepEqual(hidden(s), [4, 9]),
	},
	"(unfold | uncollapse) [all] regions": {
		say: ["unfold all regions", "uncollapse regions"],
		prepare: inOrder(run("editor.foldAll"), async (p) => eventually(async () => deepEqual(hidden(await p.state()), [4, 9]))),
		check: (p, s) => deepEqual(hidden(s), []),
	},
	"toggle word wrap": {
		say: ["toggle word wrap"],
		prepare: inOrder(select([2, 1]), run("probe.edit", "// " + "wrap ".repeat(80))),
		// Without wrapping, the long line is one of the lines on the screen.
		check: async (p) => ok(await p.dom(() => [...document.querySelectorAll(".view-line")].filter((e) => /^(\/\/ )?wrap/.test(e.innerText)).length > 1)),
	},
	"join line": { say: ["join line"], prepare: select([5, 1]), check: (p, s) => match(line(s, 5), /name; return shout/) },
};

export const setUp = (model) => model;

// The checks that have run, by command and keys: phrases that press the same
// keys do the same.
const done = new Map();

export const checks = Object.fromEntries(Object.entries(commands).map(([spec, command]) => [spec, {
	say: command.say,
	shared: command.shared,
	note: command.note,
	check(model) {
		const chords = model.waiting; // what Caster pressed, with no VS Code there yet
		const id = `${spec} ${JSON.stringify(chords)}`;
		if (!done.has(id)) {
			done.set(id, withVSCode(async (p) => {
				await command.prepare?.(p);
				await p.page.waitForTimeout(100);
				await p.dom((c) => window.keys.pressAll(window, c), chords);
				try {
					await eventually(async () => command.check(p, await p.state()));
				} catch (err) {
					err.message += `\nVS Code has: ${JSON.stringify(await p.state())}`;
					throw err;
				}
			}));
		}
		return done.get(id);
	},
}]));

const TERMINAL = "Its terminal has no shell here.";
const DEBUGGER = "There's no debugger here.";
const GITLENS = "Needs the GitLens extension.";
const BOOKMARKS = "Needs a bookmarks extension.";
const SELECTION = "Needs the “Quick and Simple Text Selection” extension.";
const WINDOW = "VS Code has no window of its own here.";
const ZOOM = "In a browser, VS Code leaves zooming to the browser.";
const PREVIEW = "Its tab opens, but without the preview: VS Code only shows those from a web address of their own.";
const FOLDER = "There's only the one project here.";
const NAVIGATE = "Caster takes it as “go to” and a file's name, and looks for that file.";

// The commands with no check, and why.
export const notCovered = {
	"[show] terminal": TERMINAL,
	"go to next [<n>]": NAVIGATE,
	"go to prior [<n>]": NAVIGATE,
	"select [in] brackets [<n>]": "Needs a bracket selection extension.",
	"all current selection": "Caster presses ctrl+l, which now selects the line instead.",
	"select between <between_parables> [<n>]": SELECTION,
	"select around <around_parables> [<n>]": SELECTION,
	"zoom in [<n>]": ZOOM,
	"zoom out [<n>]": ZOOM,
	"markdown preview": PREVIEW,
	"markdown preview side": PREVIEW,
	"new window": WINDOW,
	"close window": WINDOW,
	"close workspace": FOLDER,
	"close folder": FOLDER,
	"open folder": FOLDER,
	"snippets": "Caster goes through the File menu, whose letters have changed: it opens the settings.",
	"windows explorer here": WINDOW,
	"show active file in new window": WINDOW,
	"(find | jump [to]) previous <text>": "Caster finds the next one instead: an error in it leaves out the shift+Return that would go back.",
	"<nth> tab": "Caster presses ctrl and a number, which goes to that pane, not that tab.",
	"go to required definition": "Its keys go on before VS Code has found the definition, which takes it a moment.",
	"step over [<n>]": DEBUGGER,
	"step into": DEBUGGER,
	"step out [of]": DEBUGGER,
	"resume": DEBUGGER,
	"stopper": DEBUGGER,
	"continue": DEBUGGER,
	"new terminal": TERMINAL,
	"terminal scroll up": TERMINAL,
	"terminal scroll down": TERMINAL,
	"terminal page up": TERMINAL,
	"terminal page down": TERMINAL,
	"altar kick": "Clicks with the mouse, which the page doesn't have yet.",
	"run this line": "VS Code has no such shortcut unless you add one.",
	"toggle blame": GITLENS,
	"lens commit details": GITLENS,
	"lens file history": GITLENS,
	"lens repo status": GITLENS,
	"toggle git lens": GITLENS,
	"mark (prev | prior | previous)": BOOKMARKS,
	"mark next": BOOKMARKS,
};
