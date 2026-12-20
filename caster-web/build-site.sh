#!/bin/sh
# Builds the web page into ./dist/site, a static site for any web server
# (such as GitHub Pages), from the rest of ./dist:
#
#   ./build-site.sh
#
#   index.html, worker.mjs, mic-worklet.js   the page (app/)
#   coi-serviceworker.js                     makes the page cross-origin isolated
#   brotli-decode.js                         Google's Brotli decoder
#   pyodide/                                 Pyodide and the packages it provides
#   wheels/                                  the other Python packages (dist/wheels)
#   python.tar                               Caster, Dragonfly, KAG and caster_web.py
#                                            (dist/python)
#   site.json                                what the worker downloads, with sizes
#                                            and checksums
#
# The model isn't here: the worker downloads it from Hugging Face (HF_REPO, at
# HF_COMMIT), and site.json has its files' sizes and SHA-256 checksums, from
# Hugging Face's API.
#
# Needs dist/python and dist/wheels (build.sh), node_modules (npm install), and
# network access.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
SITE="$DIST/site"
HF_REPO=torxantenna/kaldi_model_daanzu_20211030-smalllm-caster-web
HF_COMMIT=b82815fcddd5147fa97656903fe0664cfaa3d0b3
PYODIDE_VERSION=314.0.8
# Google's JavaScript Brotli decoder (MIT), for browsers whose
# DecompressionStream doesn't do Brotli.
BROTLI_VERSION=v1.1.0
BROTLI_SHA256=b7924dfa0f428a31ad655970218d1573b56c1830132e894c37934a5e5e7586eb
# What Caster, Dragonfly and KAG need from Pyodide's own packages (their
# dependencies are added from pyodide-lock.json).
PYODIDE_PACKAGES="cffi numpy six packaging regex future setuptools"

[ -d "$HERE/node_modules/pyodide" ] || (cd "$HERE" && npm install --silent)
PYODIDE="$HERE/node_modules/pyodide"
[ "$(node -p "require('$PYODIDE/package.json').version")" = "$PYODIDE_VERSION" ]

rm -rf "$SITE"
mkdir -p "$SITE/pyodide" "$SITE/wheels"
cp "$HERE"/app/* "$SITE/"
cp "$HERE/node_modules/coi-serviceworker/coi-serviceworker.js" "$SITE/"

curl --fail --location --silent --show-error -o "$SITE/brotli-decode.js" \
	"https://raw.githubusercontent.com/google/brotli/$BROTLI_VERSION/js/decode.js"
echo "$BROTLI_SHA256  $SITE/brotli-decode.js" | sha256sum -c --quiet

# Pyodide, and its packages that are needed, checked against its lock file.
for f in pyodide.mjs pyodide.asm.mjs pyodide.asm.wasm python_stdlib.zip pyodide-lock.json; do
	cp "$PYODIDE/$f" "$SITE/pyodide/"
done
node - "$PYODIDE" "$SITE/pyodide" "$PYODIDE_VERSION" $PYODIDE_PACKAGES <<'EOF'
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const [pyodide, out, version, ...wanted] = process.argv.slice(2);
const lock = JSON.parse(fs.readFileSync(path.join(pyodide, "pyodide-lock.json")));
const names = new Set();
const add = (n) => {
	if (names.has(n)) return;
	names.add(n);
	for (const d of lock.packages[n].depends) add(d);
};
wanted.forEach(add);
(async () => {
	for (const n of [...names].sort()) {
		const { file_name, sha256 } = lock.packages[n];
		// Pyodide keeps the packages it has downloaded next to itself.
		let buf = fs.existsSync(path.join(pyodide, file_name)) ? fs.readFileSync(path.join(pyodide, file_name)) : null;
		if (!buf || crypto.createHash("sha256").update(buf).digest("hex") !== sha256) {
			const url = `https://cdn.jsdelivr.net/pyodide/v${version}/full/${file_name}`;
			const res = await fetch(url);
			if (!res.ok) throw new Error(`${url}: ${res.status}`);
			buf = Buffer.from(await res.arrayBuffer());
		}
		if (crypto.createHash("sha256").update(buf).digest("hex") !== sha256) throw new Error(`${file_name}: wrong checksum`);
		fs.writeFileSync(path.join(out, file_name), buf);
	}
	console.log(`Pyodide packages: ${[...names].sort().join(" ")}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
EOF

cp "$DIST"/wheels/*.whl "$SITE/wheels/"
tar --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner --exclude=__pycache__ \
	-C "$DIST/python" -cf "$SITE/python.tar" .

# site.json: the files the worker downloads.
node - "$SITE" "$HF_REPO" "$HF_COMMIT" $PYODIDE_PACKAGES <<'EOF'
const fs = require("fs");
const path = require("path");
const [site, repo, commit, ...packages] = process.argv.slice(2);
(async () => {
	const api = `https://huggingface.co/api/models/${repo}/tree/${commit}/browser`;
	const res = await fetch(api);
	if (!res.ok) throw new Error(`${api}: ${res.status}`);
	const model = {};
	for (const f of await res.json()) {
		model[path.basename(f.path)] = {
			url: `https://huggingface.co/${repo}/resolve/${commit}/${f.path}`,
			size: f.size,
			sha256: f.lfs.oid,
		};
	}
	const size = (f) => fs.statSync(path.join(site, f)).size;
	const config = {
		model: {
			repository: `https://huggingface.co/${repo}/tree/${commit}`,
			files: model,
		},
		python: { url: "python.tar", size: size("python.tar") },
		wheels: fs.readdirSync(path.join(site, "wheels")).sort().map((w) => ({ url: `wheels/${w}`, size: size(`wheels/${w}`) })),
		pyodidePackages: packages,
	};
	fs.writeFileSync(path.join(site, "site.json"), JSON.stringify(config, null, "\t") + "\n");
})().catch((e) => { console.error(e.message); process.exit(1); });
EOF
du -sh "$SITE"
echo "Built $SITE"
