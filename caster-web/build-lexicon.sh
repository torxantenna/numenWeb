#!/bin/sh
# Adds pronunciations for the words in Caster's grammars, those for the
# applications the page imitates included (app/apps/apps.json), that the model's
# lexicon lacks, to OUTDIR/model/user_lexicon.txt, as native Caster does the
# first time it starts with the Kaldi engine:
#
#   ./build-lexicon.sh OUTDIR
#
# KAG generates them with g2p_en (auto_add_to_user_lexicon, on by default),
# saves them in the model's user_lexicon.txt, and rebuilds the lexicon FST and
# tables from it. Later starts find the words there. In the browser g2p_en
# isn't installed, so this runs Caster natively, once, at build time: the
# browser then starts from the same model files as a native installation after
# its first start.
#
# g2p_en needs NLTK's part-of-speech tagger. The model includes the data for
# it (in g2p/), in the format NLTK used until 3.8.1; NLTK 3.9 and later want
# another format and fail, so new native installations currently don't get
# these pronunciations. NLTK is pinned to 3.8.1 here.
#
# Needs OUTDIR/python and OUTDIR/model (sources.sh, fetch-model.sh), and
# Python 3.9 to 3.13 for KAG's Linux wheel. The virtual environment goes in
# $WORKDIR/lexicon-venv (default ./work).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(cd "$1" && pwd)"
WORK="${WORKDIR:-$HERE/work}"
VENV="$WORK/lexicon-venv"

if ! [ -x "$VENV/bin/python" ]; then
	python3 -m venv "$VENV"
	# KAG's native Linux build and g2p_en, plus what Dragonfly's Kaldi
	# engine and Caster import. Dragonfly and Caster themselves come from
	# OUTDIR/python, as in the browser.
	"$VENV/bin/pip" install --quiet \
		kaldi-active-grammar==3.2.0 g2p_en==2.1.0 nltk==3.8.1 \
		webrtcvad-wheels==2.0.14.post1 \
		lark==1.3.1 six packaging regex tomlkit==0.15.3 appdirs==1.4.4 \
		mock==5.2.0 future pyperclip==1.11.0
fi

# Dragonfly, Caster and caster_web.py from OUTDIR/python, but KAG from the
# virtual environment, where its native library is.
PYPATH="$WORK/lexicon-path"
rm -rf "$PYPATH"
mkdir -p "$PYPATH"
for f in dragonfly Caster caster_web.py; do
	ln -s "$OUT/python/$f" "$PYPATH/$f"
done

HOME="$WORK/lexicon-home" "$VENV/bin/python" -I - "$PYPATH" "$OUT/model" "$WORK/lexicon-tmp" \
	"$HERE/app/apps/apps.json" <<'EOF'
import json, os, sys
path, model_dir, tmp_dir, apps_json = sys.argv[1:]
sys.path.insert(0, path)
os.makedirs(os.environ["HOME"], exist_ok=True)
import caster_web
# The rules for the applications the page imitates, so their words are added too.
with open(apps_json) as f:
    app_rules = [rule for app in json.load(f) for rule in app["rules"]]
# As a native installation runs it: KAG adds missing words with g2p_en.
caster_web.start("kaldi", on_keys=lambda e: None, on_print=lambda s: None,
                 caster_dir=os.path.join(path, "Caster"), model_dir=model_dir,
                 tmp_dir=tmp_dir, lazy_compilation=False, app_rules=app_rules,
                 auto_add_to_user_lexicon=True)
with open(os.path.join(model_dir, "user_lexicon.txt")) as f:
    words = sorted({line.split()[0] for line in f if line.strip()})
print("%d words in user_lexicon.txt: %s" % (len(words), " ".join(words)))
EOF
