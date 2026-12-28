// What the tests in Node share: Pyodide with Caster's Python code, and the
// imitation applications (app/apps/) for it to press keys in, without the page
// or its worker.
import { loadPyodide } from "pyodide";
import fs from "node:fs";
import path from "node:path";
import { Desktop } from "../app/apps/desktop.mjs";

export const apps = JSON.parse(fs.readFileSync(new URL("../app/apps/apps.json", import.meta.url)));

// Returns { py, desktop, mount }. dist is the output of build.sh; log gets
// Python's output. In Python, `press(events)` presses key events in the
// application in front and returns their names, and `start(engine, **options)`
// is caster_web.start with the applications' rules.
export async function loadCaster(dist, log) {
	const py = await loadPyodide({ stdout: log, stderr: log });
	const mount = (host, at) => {
		py.FS.mkdirTree(at);
		py.FS.mount(py.FS.filesystems.NODEFS, { root: fs.realpathSync(host) }, at);
	};
	mount(path.join(dist, "python"), "/python");
	mount(path.join(dist, "wheels"), "/wheels");
	await py.loadPackage(["micropip", "cffi", "numpy", "six", "packaging", "regex", "future", "setuptools"],
		{ messageCallback: () => {} });
	const desktop = new Desktop(apps);
	py.globals.set("desktop", desktop);
	py.globals.set("press_json", (chords) => desktop.press(JSON.parse(chords)));
	py.globals.set("APP_RULES", py.toPy(apps.flatMap((app) => app.rules)));
	await py.runPythonAsync(`
import json, logging, micropip, os, sys
await micropip.install(["emfs:/wheels/" + w for w in os.listdir("/wheels")], deps=False)
os.environ["HOME"] = "/home/caster"
os.makedirs("/home/caster", exist_ok=True)
sys.path.insert(0, "/python")
logging.basicConfig(level=logging.ERROR)
import caster_web

class Desk(caster_web.Desk):
    def foreground(self):
        window = desktop.foreground()
        return (window.executable, window.title)

    def get_clipboard(self):
        return desktop.clipboard

    def set_clipboard(self, text):
        desktop.clipboard = text

def press(events):
    chords = caster_web.key_chords(events)
    press_json(json.dumps(chords))
    return caster_web.key_names(chords)

def start(engine_name, **options):
    return caster_web.start(engine_name, app_rules=APP_RULES, desk=Desk(),
                            on_print=lambda s: print("  [caster]", s.strip()), **options)
`);
	return { py, desktop, mount };
}
