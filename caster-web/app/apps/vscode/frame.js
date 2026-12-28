// Prepares frame.html for VS Code, before its own scripts run.
"use strict";

// What the page gives the frame: a clipboard, shared with Caster and the other
// applications, and what to do when VS Code goes full screen.
window.host = { clipboard: "", onFullScreen() {} };

const define_ = (object, name, value) => Object.defineProperty(object, name, { configurable: true, ...value });

// Caster presses the shortcuts for Windows, so VS Code should have those, on any
// computer. It goes by the user agent.
{
	const userAgent = navigator.userAgent.replace(/\([^)]*\)/, "(Windows NT 10.0; Win64; x64)");
	define_(navigator, "userAgent", { value: userAgent });
	define_(navigator, "keyboard", { value: undefined }); // assume a US keyboard, as Caster does
}

// VS Code would keep its state in IndexedDB, but the project starts afresh each
// time, so its state should too. Without IndexedDB it uses memory.
define_(window, "indexedDB", { value: { open() { throw new Error("not in this frame"); } } });

// Commands such as "copy path" use this. The real clipboard gets it too, when
// the browser lets it.
{
	const real = navigator.clipboard;
	define_(navigator, "clipboard", { value: {
		async writeText(text) {
			window.host.clipboard = text;
			await real?.writeText(text).catch(() => {});
		},
		async readText() { return window.host.clipboard; },
	} });
}

// Caster's keys should work while the visitor is elsewhere on the page, such as
// at its "Stop" button. VS Code ignores most keys when it isn't focused, so it's
// not told when the whole frame loses the focus: then, unlike when the focus
// moves within it, the active element stays the same.
for (const type of ["blur", "focusout"]) {
	window.addEventListener(type, (e) => {
		if (e.target === window || e.target === document.activeElement) e.stopImmediatePropagation();
	}, true);
}
document.hasFocus = () => true;

// A page can only go full screen when it's clicked, not when it's spoken to, so
// the frame fills the page instead.
{
	let element = null;
	const change = (to) => {
		element = to;
		window.host.onFullScreen(!!to);
		document.dispatchEvent(new Event("fullscreenchange"));
	};
	define_(document, "fullscreen", { get: () => !!element });
	define_(document, "fullscreenElement", { get: () => element });
	define_(document, "webkitIsFullScreen", { value: undefined });
	Element.prototype.requestFullscreen = async function () { change(this); };
	document.exitFullscreen = async () => change(null);
}

// workbench.js reads its configuration from here.
{
	const uri = (href) => {
		const { protocol, host, pathname } = new URL(href, location.href);
		return { scheme: protocol.slice(0, -1), authority: host, path: pathname };
	};
	window.product = {
		productConfiguration: {
			nameShort: "VS Code", nameLong: "Visual Studio Code", version: "1.91.1", enableTelemetry: false,
			extensionEnabledApiProposals: { "caster-web.files": ["fileSearchProvider", "textSearchProvider"] },
		},
		// Previews, such as Markdown's, don't work without a web address of their
		// own for each. This says so, instead of asking Microsoft's server for one.
		webviewEndpoint: new URL("preview", location.href).href,
		// test/apps/vscode.mjs adds another.
		additionalBuiltinExtensions: ["files", ...window.extraExtensions ?? []].map(uri),
		folderUri: { scheme: "memfs", path: "/project" },
		configurationDefaults: {
			"keyboard.dispatch": "keyCode",
			"window.autoDetectColorScheme": true,
			"window.confirmBeforeClose": "never",
			"window.title": "${dirty}${activeEditorShort}${separator}${rootName}${separator}${appName}",
			"workbench.startupEditor": "none",
			"workbench.tips.enabled": true,
			"workbench.enableExperiments": false,
			// These would ask npm's registry for libraries' types.
			"typescript.disableAutomaticTypeAcquisition": true,
			"typescript.tsserver.web.typeAcquisition.enabled": false,
			"editor.minimap.enabled": false,
			"files.simpleDialog.enable": true,
			"security.workspace.trust.enabled": false,
		},
	};
}

// Loads VS Code's program, from where base.js says: { url, integrity }, with
// the SHA-384 of each file here, if it's another site's.
const { url: vscodeUrl, integrity = {} } = window.vscodeBase;
const vscode = new URL(vscodeUrl, new URL("../../vscode/", location.href)).href;

function configureLoader() {
	// The page that extensions start from has to come from this site.
	const page = "vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html";
	const paths = { [page]: new URL(`../../vscode/out/${page}`, location.href).href };
	for (const [name, file] of Object.entries(self.webPackagePaths)) paths[name] = `${vscode}node_modules/${name}/${file}`;
	require.config({
		baseUrl: `${vscode}out`,
		paths,
		trustedTypesPolicy: window.trustedTypes?.createPolicy("amdLoader", { createScriptURL: (url) => url }),
	});
}

let programLoaded;
function loadVSCode() {
	programLoaded = Promise.all([
		["out/vs/workbench/workbench.web.main.css"],
		["out/vs/loader.js"],
		["out/vs/webPackagePaths.js", configureLoader],
		["out/vs/workbench/workbench.web.main.nls.js"],
		["out/vs/workbench/workbench.web.main.js"],
		["out/vs/code/browser/workbench/workbench.js"],
	].map(([file, then]) => new Promise((resolve, reject) => {
		const css = file.endsWith(".css");
		const element = document.createElement(css ? "link" : "script");
		element.crossOrigin = "anonymous";
		if (integrity[file]) element.integrity = integrity[file];
		element.onload = () => {
			then?.();
			resolve();
		};
		element.onerror = () => reject(new Error(`${vscode}${file} didn't load`));
		if (css) {
			element.dataset.name = "vs/workbench/workbench.web.main";
			element.rel = "stylesheet";
			element.href = vscode + file;
		} else {
			element.async = false; // run in this order
			element.src = vscode + file;
		}
		document.head.append(element);
	})));
	programLoaded.catch(() => {}); // window.ready says so
}

// Opens the first file once the project is there; then it's ready. Returns VS
// Code's commands.
window.ready = new Promise((resolve, reject) => {
	window.addEventListener("load", () => programLoaded.then(() => require(["vs/workbench/workbench.web.main"], async ({ commands, URI }) => {
		const file = URI.from({ scheme: "memfs", path: "/project/greeter.js" });
		for (;;) {
			try {
				await commands.executeCommand("files.ready");
				break;
			} catch {
				await new Promise((r) => setTimeout(r, 50));
			}
		}
		if (innerWidth < 600) await commands.executeCommand("workbench.action.closeSidebar");
		await commands.executeCommand("vscode.open", file);
		resolve(commands);
	})).catch(reject));
});
