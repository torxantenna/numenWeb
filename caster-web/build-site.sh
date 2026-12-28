#!/bin/sh
# Builds the web page into ./dist/site, a static site for any web server
# (such as GitHub Pages), from the rest of ./dist:
#
#   ./build-site.sh
#
#   index.html, worker.mjs, mic-worklet.js   the page (app/)
#   apps/                                    the imitation applications (app/apps/)
#   coi-serviceworker.js                     makes the page cross-origin isolated
#   brotli-decode.js                         Google's Brotli decoder
#   pyodide-lock.json                        Pyodide's lock file, with its packages'
#                                            checksums
#   wheels/                                  the other Python packages (dist/wheels)
#   v86/, xterm/                              the PC emulator and terminal that the
#                                            imitation Git Bash uses
#   vm/                                      its machine (dist/vm)
#   vscode/                                  VS Code (npm's vscode-web)
#   python.tar                               Caster, Dragonfly, KAG and caster_web.py
#                                            (dist/python)
#   site.json                                what the worker downloads, with sizes
#                                            and checksums
#
# The model isn't here: the worker downloads it from Hugging Face (HF_REPO, at
# HF_COMMIT), and site.json has its files' sizes and SHA-256 checksums, from
# Hugging Face's API.
#
# Nor is Pyodide: the worker loads it, and the packages it provides, from
# Pyodide's CDN, jsDelivr (PYODIDE_CDN). Pyodide checks each package against
# its SHA-256 in the lock file (with the fetch's integrity option), and the
# worker gives it this site's copy, so the CDN can't change them unnoticed.
# Pyodide itself (pyodide.mjs, pyodide.asm.mjs, pyodide.asm.wasm and
# python_stdlib.zip) isn't checked in the browser: that comes down to trusting
# jsDelivr. This checks that the CDN's files are the npm package's, and that
# the packages are there and match the lock file.
#
# Needs dist/python, dist/wheels and dist/vm (build.sh), node_modules (npm install), and
# network access.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$HERE/dist"
SITE="$DIST/site"
HF_REPO=torxantenna/kaldi_model_daanzu_20211030-smalllm-caster-web
HF_COMMIT=b82815fcddd5147fa97656903fe0664cfaa3d0b3
PYODIDE_VERSION=314.0.8
PYODIDE_CDN=https://cdn.jsdelivr.net/pyodide/v$PYODIDE_VERSION/full/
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
mkdir -p "$SITE/wheels"
cp -r "$HERE"/app/* "$SITE/"
cp "$HERE/node_modules/coi-serviceworker/coi-serviceworker.js" "$SITE/"
cp -r "$HERE/node_modules/vscode-web/dist" "$SITE/vscode"
cp "$HERE/node_modules/vscode-web/LICENSE" "$SITE/vscode/"
mkdir "$SITE/v86" "$SITE/xterm" "$SITE/vm"
cp "$HERE"/node_modules/v86/build/libv86.mjs "$HERE"/node_modules/v86/build/v86.wasm \
	"$HERE"/node_modules/v86/LICENSE "$SITE/v86/"
for f in xterm/lib/xterm.mjs xterm/css/xterm.css xterm/LICENSE addon-fit/lib/addon-fit.mjs; do
	cp "$HERE/node_modules/@xterm/$f" "$SITE/xterm/"
done
cp "$DIST"/vm/state.bin.br "$DIST"/vm/packages.txt "$SITE/vm/"

curl --fail --location --silent --show-error -o "$SITE/brotli-decode.js" \
	"https://raw.githubusercontent.com/google/brotli/$BROTLI_VERSION/js/decode.js"
echo "$BROTLI_SHA256  $SITE/brotli-decode.js" | sha256sum -c --quiet

# Pyodide's lock file, and checks of the CDN's copy of Pyodide: its files are
# the npm package's, and the packages that are needed are there and match the
# lock file.
cp "$PYODIDE/pyodide-lock.json" "$SITE/"
node - "$PYODIDE" "$PYODIDE_CDN" $PYODIDE_PACKAGES <<'EOF'
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const [pyodide, cdn, ...wanted] = process.argv.slice(2);
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const get = async (name) => {
	const res = await fetch(cdn + name);
	if (!res.ok) throw new Error(`${cdn}${name}: ${res.status}`);
	return Buffer.from(await res.arrayBuffer());
};
const lock = JSON.parse(fs.readFileSync(path.join(pyodide, "pyodide-lock.json")));
const names = new Set();
const add = (n) => {
	if (names.has(n)) return;
	names.add(n);
	for (const d of lock.packages[n].depends) add(d);
};
wanted.forEach(add);
(async () => {
	for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) {
		if (sha256(await get(f)) !== sha256(fs.readFileSync(path.join(pyodide, f)))) {
			throw new Error(`${cdn}${f} isn't the npm package's`);
		}
	}
	for (const n of [...names].sort()) {
		const { file_name } = lock.packages[n];
		if (sha256(await get(file_name)) !== lock.packages[n].sha256) throw new Error(`${file_name}: wrong checksum`);
	}
	console.log(`Pyodide packages, checked on the CDN: ${[...names].sort().join(" ")}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
EOF

cp "$DIST"/wheels/*.whl "$SITE/wheels/"
tar --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner --exclude=__pycache__ \
	-C "$DIST/python" -cf "$SITE/python.tar" .

# site.json: the files the worker downloads.
node - "$SITE" "$HF_REPO" "$HF_COMMIT" "$PYODIDE_CDN" $PYODIDE_PACKAGES <<'EOF'
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const [site, repo, commit, cdn, ...packages] = process.argv.slice(2);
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
		vm: {
			url: "vm/state.bin.br",
			size: size("vm/state.bin.br"),
			sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(site, "vm/state.bin.br"))).digest("hex"),
		},
		python: { url: "python.tar", size: size("python.tar") },
		wheels: fs.readdirSync(path.join(site, "wheels")).sort().map((w) => ({ url: `wheels/${w}`, size: size(`wheels/${w}`) })),
		pyodide: { url: cdn, lockFile: "pyodide-lock.json", packages },
	};
	fs.writeFileSync(path.join(site, "site.json"), JSON.stringify(config, null, "\t") + "\n");
})().catch((e) => { console.error(e.message); process.exit(1); });
EOF
du -sh "$SITE"
echo "Built $SITE"
