// The pages the imitation of Chrome can show. Nothing comes from the network:
// these are a few made-up pages, and a placeholder for any other address.
//
// A page is { title, blocks }, and a block is { type, text, url }: type is
// "h1", "h2", "p" or "link" (which has the url).
const h1 = (text) => ({ type: "h1", text });
const h2 = (text) => ({ type: "h2", text });
const p = (text) => ({ type: "p", text });
const link = (text, url) => ({ type: "link", text, url });

export const NEW_TAB = "chrome://newtab";
export const HOME = "https://caster.example/";
export const searchURL = (query) => `https://www.google.com/search?q=${encodeURIComponent(query).replace(/%20/g, "+")}`;

const query = (url, name) => new URL(url).searchParams.get(name) ?? "";

const PAGES = {
	[HOME]: {
		title: "Caster in your browser",
		blocks: [
			h1("Welcome to the imitation browser"),
			p("Caster is a voice programming toolkit. It has rules for the application in front, so while this " +
				"window is, you can say “new tab”, “address bar” or “show history”."),
			p("Select some words on this page and say “google that”, or say “find next” and search for a word."),
			h2("Places to go"),
			link("Caster's source code", "https://github.com/dictation-toolbox/Caster"),
			link("An article about speech recognition", "https://en.wikipedia.org/wiki/Speech_recognition"),
			link("Caster's documentation", "https://caster.readthedocs.io/"),
		],
	},
	"https://github.com/dictation-toolbox/Caster": {
		title: "dictation-toolbox/Caster",
		blocks: [
			h1("dictation-toolbox/Caster"),
			p("Dragonfly-based voice programming and accessibility toolkit."),
			link("Read the documentation", "https://caster.readthedocs.io/"),
			link("Dragonfly, the speech recognition framework", "https://github.com/dictation-toolbox/dragonfly"),
		],
	},
	"https://en.wikipedia.org/wiki/Speech_recognition": {
		title: "Speech recognition",
		blocks: [
			h1("Speech recognition"),
			p("Speech recognition turns spoken language into text, or into commands, by computer."),
			p("A command grammar says which phrases can be spoken, so it can be recognized more reliably than " +
				"free dictation, where any word can follow any other."),
			link("Back to the home page", HOME),
		],
	},
	"https://caster.readthedocs.io/": {
		title: "Caster documentation",
		blocks: [
			h1("Caster documentation"),
			p("Rules for applications are active only while their application is in front. The others are always active."),
			link("Caster's source code", "https://github.com/dictation-toolbox/Caster"),
		],
	},
};

const DOWNLOADS = ["caster-quick-reference.pdf", "speech-model.zip"];

// What typing something in the address bar opens: an address, or a search.
export function resolve(typed) {
	typed = typed.trim();
	if (/^(https?|chrome|view-source):/i.test(typed)) return typed;
	if (/^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(typed)) return `https://${typed}${typed.includes("/") ? "" : "/"}`;
	return searchURL(typed);
}

// browser: the Chrome model, whose own pages (chrome://) show its state.
export function pageAt(url, browser) {
	if (url === NEW_TAB) return { title: "New Tab", blocks: [] };
	if (Object.hasOwn(PAGES, url)) return PAGES[url];
	if (url.startsWith("view-source:")) {
		const of = url.slice("view-source:".length);
		const { title, blocks } = pageAt(of, browser);
		const tags = { h1: "h1", h2: "h2", p: "p", link: "a" };
		return {
			title: url,
			source: true,
			blocks: [p("<!doctype html>"), p(`<title>${title}</title>`),
				...blocks.map((b) => p(`<${tags[b.type]}>${b.text}</${tags[b.type]}>`))],
		};
	}
	switch (url) {
	case "chrome://history":
		return {
			title: "History",
			blocks: [h1("History"), ...browser.history.length
				? browser.history.toReversed().map((v) => link(v.title, v.url)) : [p("Your browsing history appears here.")]],
		};
	case "chrome://downloads":
		return { title: "Downloads", blocks: [h1("Downloads"), ...DOWNLOADS.map(p)] };
	case "chrome://bookmarks":
		return { title: "Bookmarks", blocks: [h1("Bookmarks"), ...browser.bookmarks.map((b) => link(b.title, b.url))] };
	case "chrome://extensions":
		return { title: "Extensions", blocks: [h1("Extensions"), p("There are no extensions in this imitation.")] };
	case "chrome://settings":
		return {
			title: "Settings",
			blocks: [h1("Settings"), p("You and the browser"), p("Privacy and security"), p("Appearance"), p("Search engine")],
		};
	case "chrome://settings/clearBrowserData":
		return {
			title: "Settings",
			blocks: [h1("Clear browsing data"), p("Browsing history"), p("Cookies and other site data"), p("Cached images and files")],
		};
	}
	let host;
	try {
		host = new URL(url).hostname;
	} catch {
		host = "";
	}
	if (host === "www.google.com" && query(url, "q")) {
		const q = query(url, "q");
		return {
			title: `${q} - Search`,
			blocks: [h1(`Results for “${q}”`), p("This is an imitation, so nothing was searched."),
				link(`${q}, in the encyclopedia`, `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`),
				link("Caster's documentation", "https://caster.readthedocs.io/")],
		};
	}
	if (host === "en.wikipedia.org" && query(url, "search")) {
		const q = query(url, "search");
		return { title: q, blocks: [h1(q), p(`An encyclopedia article about “${q}” would be here.`), link("Home page", HOME)] };
	}
	return {
		title: host || url,
		blocks: [h1(host || url), p("This is an imitation browser, so it doesn't load real pages."), link("Home page", HOME)],
	};
}
