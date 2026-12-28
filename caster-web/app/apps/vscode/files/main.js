// A VS Code extension that keeps the sample project in memory, and searches it.
"use strict";
const vscode = require("vscode");

const PROJECT = {
	"greeter.js": `import { shout } from "./shout.js";

// Says hello to someone.
export function greet(name) {
	const greeting = "Hello, " + name;
	return shout(greeting);
}

function main() {
	const names = ["world", "everyone"];
	for (const name of names) {
		console.log(greet(name));
	}
}

main();
`,
	"shout.js": `// Makes a sentence louder.
export function shout(text) {
	if (text === "") {
		return "!";
	}
	return text.toUpperCase() + "!";
}
`,
	"broken.js": `// These lines have mistakes, for "next error".
const first = ;
const second = [1, 2;
`,
	"README.md": `# Greeter

Says **hello** to everyone.
`,
};

const { FileType, FileSystemError, FileChangeType, Uri, Range } = vscode;
const changed = new vscode.EventEmitter();
const root = { type: FileType.Directory, ctime: 0, mtime: 0, size: 0, children: new Map() };

const names = (uri) => uri.path.split("/").filter(Boolean);
function find(path) {
	return path.reduce((entry, name) => entry?.children?.get(name), root);
}
function get(uri) {
	const entry = find(names(uri));
	if (!entry) throw FileSystemError.FileNotFound(uri);
	return entry;
}
function parent(uri) {
	const entry = find(names(uri).slice(0, -1));
	if (!entry?.children) throw FileSystemError.FileNotFound(uri);
	return entry;
}
const fire = (type, ...uris) => changed.fire(uris.map((uri) => ({ type, uri })));

const files = {
	onDidChangeFile: changed.event,
	watch: () => new vscode.Disposable(() => {}),
	stat: get,
	readDirectory(uri) {
		const { children } = get(uri);
		if (!children) throw FileSystemError.FileNotADirectory(uri);
		return [...children].map(([name, { type }]) => [name, type]);
	},
	createDirectory(uri) {
		const now = Date.now();
		parent(uri).children.set(names(uri).at(-1), { type: FileType.Directory, ctime: now, mtime: now, size: 0, children: new Map() });
		fire(FileChangeType.Created, uri);
	},
	readFile(uri) {
		const { data } = get(uri);
		if (!data) throw FileSystemError.FileIsADirectory(uri);
		return data;
	},
	writeFile(uri, data, { create = true, overwrite = true } = {}) {
		const { children } = parent(uri);
		const name = names(uri).at(-1);
		const old = children.get(name);
		if (old?.children) throw FileSystemError.FileIsADirectory(uri);
		if (!old && !create) throw FileSystemError.FileNotFound(uri);
		if (old && create && !overwrite) throw FileSystemError.FileExists(uri);
		const now = Date.now();
		children.set(name, { type: FileType.File, ctime: old?.ctime ?? now, mtime: now, size: data.length, data });
		fire(old ? FileChangeType.Changed : FileChangeType.Created, uri);
	},
	delete(uri) {
		get(uri);
		parent(uri).children.delete(names(uri).at(-1));
		fire(FileChangeType.Deleted, uri);
	},
	rename(from, to, { overwrite }) {
		const entry = get(from);
		if (!overwrite && find(names(to))) throw FileSystemError.FileExists(to);
		parent(to).children.set(names(to).at(-1), entry);
		parent(from).children.delete(names(from).at(-1));
		fire(FileChangeType.Deleted, from);
		fire(FileChangeType.Created, to);
	},
};

// Every file, as [uri, data].
function* walk(entry = root, path = "") {
	for (const [name, child] of entry.children) {
		if (child.children) yield* walk(child, `${path}/${name}`);
		else yield [Uri.from({ scheme: "memfs", path: `${path}/${name}` }), child.data];
	}
}

function searchText(query, options, progress) {
	const source = query.isRegExp ? query.pattern : query.pattern.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
	const pattern = new RegExp(query.isWordMatch ? `\\b(?:${source})\\b` : source, query.isCaseSensitive ? "g" : "gi");
	for (const [uri, data] of walk()) {
		for (const [number, text] of new TextDecoder().decode(data).split("\n").entries()) {
			for (const match of text.matchAll(pattern)) {
				if (!match[0]) continue;
				const [start, end] = [match.index, match.index + match[0].length];
				progress.report({
					uri,
					ranges: new Range(number, start, number, end),
					preview: { text, matches: new Range(0, start, 0, end) },
				});
			}
		}
	}
	return { limitHit: false };
}

exports.activate = (context) => {
	files.createDirectory(Uri.parse("memfs:/project"));
	for (const [name, text] of Object.entries(PROJECT)) {
		files.writeFile(Uri.parse(`memfs:/project/${name}`), new TextEncoder().encode(text));
	}
	context.subscriptions.push(
		vscode.workspace.registerFileSystemProvider("memfs", files, { isCaseSensitive: true }),
		vscode.workspace.registerFileSearchProvider("memfs", { provideFileSearchResults: () => [...walk()].map(([uri]) => uri) }),
		vscode.workspace.registerTextSearchProvider("memfs", { provideTextSearchResults: searchText }),
		// frame.js waits for this.
		vscode.commands.registerCommand("files.ready", () => true),
	);
};
