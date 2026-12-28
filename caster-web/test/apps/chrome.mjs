// What each command in Caster's ChromeRule should do in the imitation of
// Chrome. test/coverage.mjs says each phrase to Caster and checks the result,
// starting each time from a new Chrome: one window, one tab, the home page.
//
// - say: phrases that run the command, with as many of its forms as is useful.
// - shared: phrases that a rule of Caster's that's always active has too, and
//   which run that rule's command instead. They must do the same.
// - before(c): prepares Chrome, without Caster.
// - check(c): what must be true afterwards.
import assert from "node:assert/strict";
import { HOME, NEW_TAB, searchURL } from "../../app/apps/chrome/sites.mjs";

const { equal, ok, deepEqual } = assert;
const A = "https://a.example/";
const B = "https://b.example/";

const openTabs = (n) => (c) => {
	for (let i = 1; i < n; i++) c.newTab(`https://tab${i + 1}.example/`);
	c.selectTab(0);
};
const visit = (...urls) => (c) => urls.forEach((url) => c.navigate(url));
const find = (text) => (c) => {
	c.openFind();
	c.tab.find.field.set(text);
	ok(c.matches.length > 2);
};
const select = (text) => (c) => {
	const start = c.pageText.indexOf(text);
	ok(start >= 0);
	c.tab.selection = { start, end: start + text.length };
	c.focusPage();
};
const showsPage = (url) => (c) => equal(c.url, url);
const panel = (kind) => (c) => equal(c.window.panel?.kind, kind);
const devTools = (c) => ok(c.tab.devTools);

export const checks = {
	"(new window|win new)": {
		say: ["new window", "win new"],
		check: (c) => { equal(c.windows.length, 2); equal(c.url, NEW_TAB); equal(c.window.incognito, false); },
	},
	"(new incognito window | incognito)": {
		say: ["new incognito window", "incognito"],
		check: (c) => { equal(c.windows.length, 2); ok(c.window.incognito); },
	},
	"new tab [<n>]|tab new [<n>]": {
		say: ["new tab three", "tab new three"],
		check: (c) => { equal(c.window.tabs.length, 4); equal(c.window.active, 3); equal(c.window.focus, "address"); },
	},
	"reopen tab [<n>]|tab reopen [<n>]": {
		say: ["reopen tab two", "tab reopen two"],
		before: (c) => { openTabs(3)(c); c.closeTab(1); c.closeTab(1); },
		check: (c) => deepEqual(c.window.tabs.map((t) => t.entries[0]), [HOME, "https://tab2.example/", "https://tab3.example/"]),
	},
	"close tab [<n>]|tab close [<n>]": {
		say: ["tab close two"],
		shared: ["close tab two"],
		before: openTabs(4),
		check: (c) => { equal(c.window.tabs.length, 2); equal(c.url, "https://tab3.example/"); },
	},
	"win close|close all tabs": {
		say: ["win close", "close all tabs"],
		before: (c) => { c.newWindow(); c.newTab(); },
		check: (c) => { equal(c.windows.length, 1); equal(c.url, HOME); },
	},
	"(next|forward) tab [<n>]|tab (right|sauce) [<n>]": {
		say: ["forward tab two", "tab right two", "tab sauce two"],
		shared: ["next tab two"],
		before: openTabs(4),
		check: (c) => equal(c.window.active, 2),
	},
	"(back|previous) tab [<n>]|tab (left|lease) [<n>]": {
		say: ["back tab two", "previous tab two", "tab left two", "tab lease two"],
		before: openTabs(4),
		check: (c) => equal(c.window.active, 2),
	},
	"go (back|prev|prior|previous) [<n>]": {
		say: ["go back two", "go prev two", "go prior two", "go previous two"],
		before: visit(A, B),
		check: showsPage(HOME),
	},
	"go (next|forward) [<n>]": {
		say: ["go next two", "go forward two"],
		before: (c) => { visit(A, B)(c); c.go(-2); },
		check: showsPage(B),
	},
	"zoom in [<n>]": { say: ["zoom in two"], check: (c) => equal(c.tab.zoom, 125) },
	"zoom out [<n>]": { say: ["zoom out two"], check: (c) => equal(c.tab.zoom, 80) },
	"zoom reset": { say: ["zoom reset"], before: (c) => { c.tab.zoom = 150; }, check: (c) => equal(c.tab.zoom, 100) },
	"(hard refresh|super refresh)": {
		say: ["hard refresh", "super refresh"],
		check: (c) => { equal(c.tab.reloads, 1); equal(c.url, HOME); },
	},
	"find (next|forward) [match] [<n>]": {
		say: ["find next match two", "find forward two"],
		before: find("a"),
		check: (c) => equal(c.tab.find.match, 2),
	},
	"find (back|prev|prior|previous) [match] [<n>]": {
		say: ["find back match", "find prev", "find previous"],
		shared: ["find prior"],
		before: find("a"),
		check: (c) => equal(c.tab.find.match, c.matches.length - 1),
	},
	"[toggle] caret browsing": { say: ["toggle caret browsing", "caret browsing"], check: panel("caret") },
	"[go] home [page]": { say: ["go home page", "home"], before: visit(A), check: showsPage(HOME) },
	"[show] history": {
		say: ["show history", "history"],
		before: visit(A),
		check: (c) => { equal(c.url, "chrome://history"); ok(c.pageText.includes("a.example")); },
	},
	"address bar": {
		say: ["address bar"],
		before: (c) => c.focusPage(),
		check: (c) => { equal(c.window.focus, "address"); equal(c.window.address.selection, HOME); },
	},
	"[show] downloads": { say: ["show downloads", "downloads"], check: showsPage("chrome://downloads") },
	"[add] bookmark": {
		say: ["add bookmark", "bookmark"],
		before: visit(A),
		check: (c) => { ok(c.bookmarks.some((b) => b.url === A)); panel("bookmark")(c); },
	},
	"bookmark all [tabs]": { say: ["bookmark all tabs", "bookmark all"], before: openTabs(3), check: panel("bookmarkAll") },
	"[show] bookmarks": { say: ["show bookmarks", "bookmarks"], check: showsPage("chrome://bookmarks") },
	"[toggle] full screen": { say: ["toggle full screen", "full screen"], check: (c) => ok(c.window.fullScreen) },
	"(show|view) page source": { say: ["show page source", "view page source"], check: showsPage(`view-source:${HOME}`) },
	"[show] (menu | three dots)": { say: ["show menu", "three dots"], check: panel("menu") },
	"[show] settings": { say: ["show settings", "settings"], check: showsPage("chrome://settings") },
	"[show chrome] task manager": { say: ["show chrome task manager", "task manager"], check: panel("tasks") },
	"(clear history|clear browsing data)": {
		say: ["clear history", "clear browsing data"],
		check: showsPage("chrome://settings/clearBrowserData"),
	},
	"[show] developer tools": { say: ["show developer tools", "developer tools"], check: devTools },
	"IRC identify": {
		say: ["IRC identify"],
		before: (c) => c.focusAddress(),
		check: (c) => equal(c.window.address.value, "/msg NickServ identify PASSWORD"),
	},
	"tab <m>|<nth> tab": { say: ["tab three", "third tab"], before: openTabs(4), check: (c) => equal(c.window.active, 2) },
	"last tab": { say: ["last tab"], before: openTabs(4), check: (c) => equal(c.window.active, 3) },
	"second last tab": { say: ["second last tab"], before: openTabs(4), check: (c) => equal(c.window.active, 2) },
	"switch focus [<n>]": {
		say: ["switch focus two"],
		before: (c) => { c.bookmarkBar = true; c.focusPage(); },
		check: (c) => equal(c.window.focus, "bookmarks"),
	},
	"[toggle] bookmark bar": { say: ["toggle bookmark bar", "bookmark bar"], check: (c) => ok(c.bookmarkBar) },
	"switch user": { say: ["switch user"], check: panel("profile") },
	"google that": {
		say: ["google that"],
		before: select("voice programming"),
		check: (c) => { equal(c.window.tabs.length, 2); equal(c.url, searchURL("voice programming")); },
	},
	"wikipedia that": {
		say: ["wikipedia that"],
		before: select("voice programming"),
		check: (c) => {
			equal(c.window.tabs.length, 2);
			equal(c.url, "https://en.wikipedia.org/w/index.php?search=voice+programming");
			equal(c.page.title, "voice programming");
		},
	},
	"[show] (extensions|plugins)": { say: ["show extensions", "plugins"], check: showsPage("chrome://extensions") },
	"more tools": { say: ["more tools"], check: (c) => { panel("menu")(c); ok(c.window.panel.submenu); } },
};

const DEBUGGER = "The imitation's developer tools have no debugger.";
const PULL_REQUEST = "Runs git on your computer, on the pull request the browser shows.";
const NOTIFICATIONS = "The imitation has no notifications.";
const ALT_C = "Caster presses alt+c, which doesn't copy the address, so it pastes whatever was on the clipboard.";

// The commands with no check, and why.
export const notCovered = {
	"new tab that": "Clicks with the mouse, which the page doesn't have yet.",
	"resume": DEBUGGER,
	"step over": DEBUGGER,
	"step into": DEBUGGER,
	"step out": DEBUGGER,
	"(duplicate tab|tab duple)": ALT_C,
	"(duplicate window|win duple)": ALT_C,
	"checkout [this] pull request [locally]": PULL_REQUEST,
	"update [this] pull request [locally]": PULL_REQUEST,
	"focus notification": NOTIFICATIONS,
	"allow notification": NOTIFICATIONS,
	"deny notification": NOTIFICATIONS,
};
