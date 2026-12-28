// What each command in Caster's GitBashRule should do in the imitation of Git
// Bash. test/coverage.mjs says each phrase to Caster and checks the result,
// starting each time from the same machine: bash, waiting at its prompt in the
// sample project (vm/seed.sh).
//
// Most of these commands type something and leave pressing Return to the user,
// so the checks go on to say "shock", Caster's word for Return.
//
// - say: phrases that run the command.
// - prepare: a shell command run first, unseen.
// - first: typed at the prompt before the phrase.
// - types: what should then be on the command line, if that's all there is to
//   check: templates, to be filled in.
// - more: typed after the phrase, before "shock".
// - check(c): what must become true after "shock". c.run(command) gives a shell
//   command's output, c.screen what the terminal shows, and c.model is the
//   model.
// - mimics: the other commands that the command says itself.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import zlib from "node:zlib";
import { V86 } from "v86";
import { GitBash } from "../../app/apps/gitbash/model.mjs";
import { Machine } from "../../app/apps/gitbash/vm.mjs";

const { Terminal } = createRequire(import.meta.url)("@xterm/headless");
const { equal, ok, match, doesNotMatch } = assert;
const root = path.join(import.meta.dirname, "../..");
const PROJECT = "/c/Users/you/project";
const ROWS = 40;
const COLS = 100;

const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Tries a check until it passes, or for a few seconds.
async function eventually(check) {
	for (const end = Date.now() + 8000; ; await sleep(20)) {
		try {
			return await check();
		} catch (err) {
			if (Date.now() > end) throw err;
		}
	}
}

// The machine, once: { machine, state, output }, with its state when bash is at
// its prompt, and what bash had printed by then.
let started = null;
let listener = null; // gets bash's output

async function start() {
	const output = [];
	listener = (bytes) => output.push(bytes);
	const state = zlib.brotliDecompressSync(fs.readFileSync(path.join(root, "dist/vm/state.bin.br")));
	const machine = new Machine(V86, {
		wasm_path: path.join(root, "node_modules/v86/build/v86.wasm"),
		initial_state: { buffer: buffer(state) },
	}, (bytes) => listener(bytes));
	await machine.ready;
	await machine.go(ROWS, COLS);
	await eventually(() => match(Buffer.concat(output).toString(), /\$ $/));
	// The checks look while git may be at work, so they mustn't lock anything.
	await machine.run(`cd ${PROJECT}; export GIT_OPTIONAL_LOCKS=0`);
	return { machine, state: await machine.emulator.save_state(), output: Buffer.concat(output) };
}

export async function setUp(model, say) {
	started ??= await start();
	const { machine, state, output } = started;
	await machine.emulator.restore_state(state);
	ok(model instanceof GitBash);
	const terminal = new Terminal({ rows: ROWS, cols: COLS, allowProposedApi: true });
	listener = (bytes) => {
		model.output(bytes);
		terminal.write(bytes);
	};
	listener(output);
	await new Promise((resolve) => terminal.write("", resolve));
	model.connect((bytes) => machine.send(bytes));
	return {
		model,
		say,
		run: async (command) => (await machine.run(command)).trimEnd(),
		get screen() {
			const { active } = terminal.buffer;
			return Array.from({ length: active.length }, (_, i) => active.getLine(i).translateToString(true)).join("\n").trimEnd();
		},
	};
}

const commandLine = (c) => c.screen.slice(c.screen.lastIndexOf("\n$ ") + 3);
const shows = (pattern) => (c) => match(c.screen, pattern);
const outputs = (command, expected) => async (c) => equal(await c.run(command), expected);
const subject = (text) => outputs("git log -1 --format=%s", text);
const STASHED = "git stash -q";

const commands = {
	"(git|get) base": { say: ["git base", "get base"], more: "--version", check: shows(/^git version 2\./m) },
	"(git|get) (initialize repository|init)": {
		say: ["git initialize repository", "get init"],
		check: shows(/Reinitialized existing Git repository/),
	},
	"(git|get) add": {
		say: ["git add", "get add"],
		check: outputs("git diff --cached --name-only", "ideas.txt\nsrc/Greeter.java"),
	},
	"(git|get) add all": {
		say: ["git add all", "get add all"],
		check: outputs("git diff --cached --name-only", "ideas.txt\nsrc/Greeter.java"),
	},
	"(git|get) commit all": {
		say: ["git commit all", "get commit all"],
		more: "Try it",
		check: async (c) => { await subject("Try it")(c); equal(await c.run("git status --short"), ""); },
	},
	"(git|get) status": { say: ["git status", "get status"], check: shows(/modified: +src\/Greeter\.java/) },
	"(git|get) commit": {
		say: ["git commit", "get commit"], prepare: "git add .", more: "Try it", check: subject("Try it"),
	},
	"(git|get) bug fix commit <n>": {
		say: ["git bug fix commit twelve", "get bug fix commit twelve"],
		mimics: ["(git|get) commit"],
		prepare: "git add .",
		check: subject("fixes #12"),
	},
	"(git|get) reference commit <n>": {
		say: ["git reference commit twelve", "get reference commit twelve"],
		mimics: ["(git|get) commit"],
		prepare: "git add .",
		check: subject("refs #12"),
	},
	"(git|get) checkout": {
		say: ["git checkout", "get checkout"],
		more: "feature",
		check: async (c) => { equal(await c.run("git branch --show-current"), "feature"); match(c.screen, /project \(feature\)/); },
	},
	"(git|get) branch": {
		say: ["git branch", "get branch"], more: "topic", check: outputs("git branch --list topic", "  topic"),
	},
	"(git|get) remote": { say: ["git remote", "get remote"], more: "-v", check: shows(/origin\s+\/srv\/project\.git \(push\)/) },
	"(git|get) merge": {
		say: ["git merge", "get merge"], more: "feature", check: subject("Merge branch 'feature'"),
	},
	"(git|get) merge tool": {
		say: ["git merge tool", "get merge tool"],
		prepare: "git merge experiment",
		check: shows(/Merging:\nREADME\.md/),
	},
	"(git|get) fetch": {
		say: ["git fetch", "get fetch"], check: outputs("git log -1 --format=%s origin/main", "Start a list of changes"),
	},
	"(git|get) push": {
		say: ["git push", "get push"],
		prepare: "git pull -q && git commit -qam Mine",
		check: outputs("git --git-dir=/srv/project.git log -1 --format=%s main", "Mine"),
	},
	"(git|get) pull": { say: ["git pull", "get pull"], check: subject("Start a list of changes") },
	"CD up": { say: ["CD up"], check: (c) => equal(c.model.title, "MINGW64:/c/Users/you") },
	"CD": { say: ["CD"], more: "src", check: (c) => equal(c.model.title, `MINGW64:${PROJECT}/src`) },
	"list": { say: ["list"], check: shows(/README\.md +ideas\.txt +src/) },
	"make directory": { say: ["make directory"], more: "docs", check: outputs("ls -d docs", "docs") },
	"undo [last] commit | (git|get) reset soft head": {
		say: ["undo last commit", "undo commit", "git reset soft head", "get reset soft head"],
		check: async (c) => { await subject("Add the greeter")(c); equal(await c.run("git diff --cached --name-only"), "README.md"); },
	},
	"(undo changes | (git|get) reset hard)": {
		say: ["undo changes", "git reset hard", "get reset hard"], check: outputs("git status --short", "?? ideas.txt"),
	},
	"stop tracking [file] | (git|get) remove": {
		say: ["stop tracking file", "stop tracking", "git remove", "get remove"],
		more: "README.md",
		check: async (c) => {
			doesNotMatch(await c.run("git ls-files"), /README/);
			equal(await c.run("ls README.md"), "README.md");
		},
	},
	"preview remove untracked | (git|get) clean preview": {
		say: ["git clean preview", "get clean preview", "preview remove untracked"],
		check: async (c) => { match(c.screen, /Would remove ideas\.txt/); equal(await c.run("ls ideas.txt"), "ideas.txt"); },
	},
	"remove untracked | (git|get) clean untracked": {
		say: ["remove untracked", "git clean untracked", "get clean untracked"],
		check: outputs("git status --short", " M src/Greeter.java"),
	},
	"(git|get) stash": {
		say: ["git stash", "get stash"],
		check: async (c) => { match(await c.run("git stash list"), /^stash@\{0\}/); equal(await c.run("git status --short"), "?? ideas.txt"); },
	},
	"(git|get) stash apply [<n>]": {
		say: ["git stash apply", "get stash apply"],
		note: "Not with a number: Caster leaves out a space, and types “git stash applystash@{2}”.",
		prepare: STASHED,
		check: outputs("git status --short", " M src/Greeter.java\n?? ideas.txt"),
	},
	"(git|get) stash list": { say: ["git stash list", "get stash list"], prepare: STASHED, check: shows(/^stash@\{0\}: WIP on main/m) },
	"(git|get) stash branch": {
		say: ["git stash branch", "get stash branch"],
		prepare: STASHED,
		check: async (c) => { equal(await c.run("git branch --show-current"), "NAME"); equal(await c.run("git stash list"), ""); },
	},
	"(git|get) cherry pick": {
		say: ["git cherry pick", "get cherry pick"], more: "feature", check: subject("Say how to run it"),
	},
	"(git|get) (abort cherry pick | cherry pick abort)": {
		say: ["git abort cherry pick", "get cherry pick abort"],
		prepare: "git cherry-pick experiment; test -f .git/CHERRY_PICK_HEAD && touch /tmp/picking",
		check: outputs("ls /tmp/picking .git/CHERRY_PICK_HEAD 2>/dev/null; git status --short", "/tmp/picking\n M src/Greeter.java\n?? ideas.txt"),
	},
	"(git|get) blame": { say: ["git blame", "get blame"], types: "git blame PATH -L FIRSTLINE,LASTLINE" },
	"search recursive": { say: ["search recursive"], check: shows(/^src\/Greeter\.java:3: +static final String PATTERN/m) },
	"search recursive count": { say: ["search recursive count"], check: shows(/wc -l\n3\n/) },
	"search recursive file type": {
		say: ["search recursive file type"], check: shows(/^\.\/src\/Greeter\.java:3: +static final String PATTERN/m),
	},
	"to file": { say: ["to file"], first: "echo hello", check: outputs("cat FILENAME", "hello") },
};

export const checks = Object.fromEntries(Object.entries(commands).map(([spec, command]) => [spec, {
	say: command.say,
	mimics: command.mimics,
	note: command.note,
	async before(c) {
		if (command.prepare) await c.run(command.prepare);
		c.model.send(command.first ?? "");
	},
	async check(c) {
		try {
			if (command.types) {
				await eventually(() => equal(commandLine(c), command.types));
				return;
			}
			c.model.send(command.more ?? "");
			c.say("shock");
			await eventually(() => command.check(c));
		} catch (err) {
			err.message += `\nThe terminal shows:\n${c.screen}`;
			throw err;
		}
	},
}]));

const WINDOW = "Opens a window of git's own, which the imitation doesn't have.";

// The commands with no check, and why.
export const notCovered = {
	"(git|get) visualize": WINDOW,
	"(git|get) visualize file": WINDOW,
	"(git|get) visualize all": WINDOW,
	"(git|get) (GUI | gooey)": WINDOW,
	"(git|get) gooey blame": WINDOW,
};
