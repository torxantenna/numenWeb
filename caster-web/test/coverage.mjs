// Checks what Caster's commands do in the imitation applications (app/apps/),
// and records which ones work:
//
//   node test/coverage.mjs DIST [--check]
//
// DIST is the output of build.sh (only its python/, wheels/ and vm/ are used, so
// ./build.sh site is enough). For each application, test/apps/ID.mjs has, for
// each command ("spec") in Caster's rules for it, either phrases and what they
// should do, or the reason there's no check. The specs come from Caster's rules
// as loaded, so a command that Caster adds, removes or changes makes this fail
// until test/apps/ID.mjs says what to do about it.
//
// Each phrase is said to Caster with Dragonfly's text engine, with only that
// application in front. A command is covered if every phrase ran that command,
// not another (or besides it only those it says itself, with Mimic), and did what
// it should. (A few phrases are also in a rule that's
// always active, which gets them first: those are checked for what they do.)
//
// It also checks which words of the commands the published model can't hear yet,
// where the model has been built (DIST/web-model).
//
// Writes the results to app/apps/coverage.json, for the page, APPS.md, and
// test/apps/unsayable.json. VS Code's checks run in headless Chromium, so this
// needs Playwright, and takes about two minutes.
// With --check, it writes nothing, and fails if they're out of date.
import fs from "node:fs";
import { Desktop } from "../app/apps/desktop.mjs";
import { apps, loadCaster } from "./caster.mjs";

const [dist, flag] = process.argv.slice(2);
const root = new URL("../", import.meta.url);

// The applications to imitate next, in order, and why.
const PLANNED = [
	["Firefox", ["FirefoxRule"], "Nearly the same commands as Chrome."],
	["File Explorer", ["IERule"], "Few commands, and easy to show."],
	["Excel", ["ExcelRule"], "Caster's “cell brov three” types `['b']3` under Python 3, which needs fixing first."],
];

const log = [];
const { py, desktop } = await loadCaster(dist, (line) => log.push(line));
const say = (() => {
	py.runPython(`
import re
from dragonfly import Choice, MappingRule, MimicFailure

specs = []  # (rule class, spec) of each command that ran

def _value(self, node, original=MappingRule.value):
    # The rule has an alternative for each command.
    specs.append((type(self).__name__, node.children[0].children[0].actor._spec))
    return original(self, node)

MappingRule.value = _value
keys = []
engine = start("text", on_keys=lambda events: keys.extend(press(events)))

def say(phrase):
    del keys[:], specs[:]
    try:
        engine.mimic(phrase)
        engine.call_timer_callback()
    except MimicFailure:
        pass
    return json.dumps({"keys": keys, "specs": specs})

def rule_specs(name):
    from castervoice.lib import control
    rule = control.nexus()._grammar_manager._managed_rules[name].get_rule_class()
    return json.dumps(list(rule.mapping))

def rule_words(name):
    # Every word in a rule's commands: all their forms, and the choices for
    # their extras.
    from castervoice.lib import control
    rule = control.nexus()._grammar_manager._managed_rules[name].get_rule_class()
    texts = list(rule.mapping)
    for extra in rule.extras:
        if isinstance(extra, Choice):
            texts.extend(extra._choices)
    return json.dumps(sorted({w for t in texts for w in re.findall(r"[\\w'-]+", re.sub(r"<\\w+>", " ", t))}))
`);
	const f = py.globals.get("say");
	return (phrase) => JSON.parse(f(phrase));
})();
const ruleSpecs = (rule) => JSON.parse(py.globals.get("rule_specs")(rule));

const ruleWords = (rule) => JSON.parse(py.globals.get("rule_words")(rule));

// The words in each application's commands that the published model's lexicon
// lacks, so nobody can say them yet: { ID: [word...] }. They get pronunciations
// when the model is next built (build-lexicon.sh).
const wordsFile = new URL("test/apps/unsayable.json", root);
let missing = JSON.parse(fs.readFileSync(wordsFile));

// Whether that's still right can only be checked where the model is.
const words = new URL(`file://${fs.realpathSync(dist)}/web-model/words.txt`);
const problems = [];
if (fs.existsSync(words)) {
	const lexicon = new Set(fs.readFileSync(words, "utf8").split("\n").map((line) => line.split(" ")[0]));
	missing = Object.fromEntries(apps.map((app) => {
		const all = new Set(app.rules.flatMap(ruleWords).map((w) => w.toLowerCase()));
		return [app.id, [...all].filter((w) => !lexicon.has(w)).sort()];
	}));
	const content = JSON.stringify(missing, null, "\t") + "\n";
	if (flag !== "--check") fs.writeFileSync(wordsFile, content);
	else if (fs.readFileSync(wordsFile, "utf8") !== content) problems.push(`test/apps/unsayable.json is out of date: run node test/coverage.mjs ${dist}`);
}
const unsayable = new Set(Object.values(missing).flat());

// The keys and state after a phrase, in a new copy of the application. If
// test/apps/ID.mjs has setUp(model, say), what it returns is what "before" and
// "check" get, instead of the model.
async function run(app, setUp, { before }, phrase) {
	const fresh = new Desktop(apps);
	desktop.apps = fresh.apps;
	for (const { model } of desktop.apps.values()) model.desktop = desktop;
	desktop.clipboard = "";
	desktop.focus(app.id);
	const { model } = desktop.app;
	const state = setUp ? await setUp(model, say) : model;
	await before?.(state);
	return { state, ...say(phrase) };
}

const coverage = {};
for (const app of apps) {
	const { checks, notCovered, setUp, parallel, tearDown } = await import(`./apps/${app.id}.mjs`);
	const known = new Set();
	const running = [];
	const commands = [];
	for (const rule of app.rules) {
		// Caster merges the rules whose commands chain into one, with this name.
		const ran = rule.endsWith("CcrRule") && !rule.endsWith("NonCcrRule") ? "PreparedRule" : rule;
		for (const spec of ruleSpecs(rule)) {
			known.add(spec);
			const inChecks = Object.hasOwn(checks, spec);
			const inNotCovered = Object.hasOwn(notCovered, spec);
			if (inChecks === inNotCovered) {
				problems.push(`${app.id}: ${spec}: ${inChecks ? "both checked and not covered" : "neither checked nor given a reason"}`);
				continue;
			}
			if (inNotCovered) {
				commands.push({ rule, spec, reason: notCovered[spec] });
				continue;
			}
			const { say: phrases = [], shared = [], mimics = [], note, check } = checks[spec];
			let keys;
			for (const phrase of [...phrases, ...shared]) {
				const from = log.length;
				const failed = (err) => problems.push(`${app.id}: “${phrase}”: ${err.message}\n${log.slice(from, to).join("\n")}`);
				let to;
				try {
					const result = await run(app, setUp, checks[spec], phrase);
					if (!result.specs.length) throw new Error("not recognized");
					const own = JSON.stringify(result.specs) === JSON.stringify([spec, ...mimics].map((s) => [ran, s]));
					if (own === shared.includes(phrase)) {
						throw new Error(`ran ${JSON.stringify(result.specs)}`);
					}
					keys ??= result.keys;
					to = log.length;
					// Those that can go on while Caster hears the next phrase do.
					if (parallel) running.push(check(result.state).catch(failed));
					else await check(result.state);
				} catch (err) {
					failed(err);
				}
			}
			// The first phrase that the published model can hear.
			const sayable = [...phrases, ...shared].find((p) => !p.split(" ").some((w) => unsayable.has(w.toLowerCase())));
			commands.push({ rule, spec, say: sayable ?? [...phrases, ...shared][0], keys, ...sayable ? {} : { unsayable: true }, ...note ? { note } : {} });
		}
	}
	await Promise.all(running);
	await tearDown?.();
	for (const spec of [...Object.keys(checks), ...Object.keys(notCovered)]) {
		if (!known.has(spec)) problems.push(`${app.id}: ${spec}: Caster has no such command`);
	}
	coverage[app.id] = commands;
}

const cell = (text) => text.replaceAll("|", "\\|");
const code = (text) => `\`${cell(text)}\``;
const works = (commands) => commands.filter((c) => !c.reason).length;
const percent = (commands) => `${works(commands)} of ${commands.length} (${Math.round(100 * works(commands) / commands.length)}%)`;
const plannedSpecs = (rules) => rules.map((r) => {
	const specs = py.runPython(`
import ast, glob
json.dumps([len({k.value for k in a.value.keys if isinstance(k, ast.Constant)})
            for f in glob.glob("/python/Caster/castervoice/rules/apps/**/*.py", recursive=True)
            for c in ast.parse(open(f).read()).body if isinstance(c, ast.ClassDef) and c.name == ${JSON.stringify(r)}
            for a in c.body if isinstance(a, ast.Assign) and a.targets[0].id == "mapping"])`);
	return JSON.parse(specs)[0];
}).reduce((a, b) => a + b);

const markdown = `# Imitation applications

<!-- Written by test/coverage.mjs. Don't edit it: change test/apps/ or test/coverage.mjs. -->

Caster has rules for particular applications, which are active only while that
application is in front. The page imitates some of them, to show those rules.
A command counts as covered when \`test/coverage.mjs\` says it to Caster and
checks that it does what it should in the imitation.

## Implemented

| Application | Caster's rules | Commands covered |
|---|---|---|
${apps.map((a) => `| [${a.name}](#${a.name.toLowerCase().replaceAll(" ", "-")}) | ${a.rules.map(code).join(", ")} | ${percent(coverage[a.id])} |`).join("\n")}

## Planned

In this order:

| Application | Caster's rules | Commands | Notes |
|---|---|---|---|
${PLANNED.map(([name, rules, why]) => `| ${name} | ${rules.map(code).join(", ")} | ${plannedSpecs(rules)} | ${cell(why)} |`).join("\n")}

## Words for the next model

The published model has no pronunciation for these words of the applications'
commands, so what's said with them can't be heard. They get one when the model is
next built and uploaded (see "Imitation applications" in [README.md](README.md)).

| Application | Words |
|---|---|
${apps.filter((a) => missing[a.id].length).map((a) => `| ${a.name} | ${missing[a.id].join(", ")} |`).join("\n")}
${apps.map((a) => `
## ${a.name}

Covered: ${percent(coverage[a.id])}.

| Command | Say | Keys |
|---|---|---|
${coverage[a.id].filter((c) => !c.reason).map((c) => `| ${code(c.spec)} | ${c.say}${c.unsayable ? " \\*" : ""}${c.note ? ` (${cell(c.note)})` : ""} | ${(c.keys ?? []).map(code).join(" ")} |`).join("\n")}
${coverage[a.id].some((c) => c.unsayable) ? `
\\* Works, but can't be heard yet: the published model has no pronunciation for
one of its words (see [Words for the next model](#words-for-the-next-model)).
` : ""}
Not covered:

| Command | Why |
|---|---|
${coverage[a.id].filter((c) => c.reason).map((c) => `| ${code(c.spec)} | ${cell(c.reason)} |`).join("\n")}
`).join("")}`;

if (!problems.length) for (const app of apps) console.log(`${app.name}: ${percent(coverage[app.id])}`);
const outputs = [
	["app/apps/coverage.json", JSON.stringify(coverage, null, "\t") + "\n"],
	["APPS.md", markdown],
];
for (const [name, content] of problems.length ? [] : outputs) {
	const file = new URL(name, root);
	if (flag !== "--check") fs.writeFileSync(file, content);
	else if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== content) {
		problems.push(`${name} is out of date: run node test/coverage.mjs ${dist}`);
	}
}
for (const p of problems) console.error(p);
process.exit(problems.length ? 1 : 0);
