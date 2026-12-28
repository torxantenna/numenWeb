// A VS Code extension for test/apps/vscode.mjs: commands that say what VS Code
// has open, and select text. Lines and columns count from 1, as VS Code shows
// them.
"use strict";
const vscode = require("vscode");

const label = (uri) => uri.path.split("/").pop();

exports.activate = (context) => {
	const command = (name, f) => context.subscriptions.push(vscode.commands.registerCommand(`probe.${name}`, f));
	command("state", () => {
		const editor = vscode.window.activeTextEditor;
		return {
			file: editor && label(editor.document.uri),
			language: editor?.document.languageId,
			text: editor?.document.getText().replace(/\r\n/g, "\n"),
			// Each as "line:column", or "line:column-line:column" from where it
			// started to the caret.
			selections: editor?.selections.map(({ anchor, active }) => {
				const [a, b] = [anchor, active].map((p) => `${p.line + 1}:${p.character + 1}`);
				return a === b ? a : `${a}-${b}`;
			}),
			visible: editor?.visibleRanges.map((r) => [r.start.line + 1, r.end.line + 1]),
			groups: vscode.window.tabGroups.all.map((g) => ({
				active: g.isActive,
				tab: g.activeTab?.label,
				tabs: g.tabs.map((t) => t.label),
				preview: g.tabs.filter((t) => t.isPreview).map((t) => t.label),
			})),
			dirty: vscode.workspace.textDocuments.filter((d) => d.isDirty).map((d) => label(d.uri)),
			breakpoints: vscode.debug.breakpoints.map((b) => b.location.range.start.line + 1),
			errors: vscode.languages.getDiagnostics().flatMap(([uri, all]) => all.map((d) => `${label(uri)}:${d.range.start.line + 1}`)),
		};
	});
	// Each selection is [line, column] or [line, column, line, column].
	command("select", (...selections) => {
		vscode.window.activeTextEditor.selections = selections.map(([a, b, c = a, d = b]) =>
			new vscode.Selection(a - 1, b - 1, c - 1, d - 1));
	});
	command("open", async (name, options = {}) => {
		await vscode.window.showTextDocument(vscode.Uri.parse(`memfs:/project/${name}`), { preview: false, ...options });
	});
	command("edit", (text) => vscode.window.activeTextEditor.edit((e) => e.insert(vscode.window.activeTextEditor.selection.active, text)));
};
