#!/bin/sh
# Writes Brotli (.br) and gzip (.gz) copies of the files in DIR that are worth
# compressing, for a web server to send instead (see server/Caddyfile). brotli
# and gzip give each copy its file's modification time, so a file is only
# compressed again once it's newer than its copies: rerunning this after a
# build only compresses what changed.
#
#   ./compress.sh DIR
set -eu

cd "$1"
for f in *.html *.js *.json *.wasm *.tar; do
	[ -e "$f" ] || continue
	if ! [ -e "$f.br" ] || [ "$f" -nt "$f.br" ]; then
		brotli --quality=11 --force --keep "$f"
	fi
	if ! [ -e "$f.gz" ] || [ "$f" -nt "$f.gz" ]; then
		gzip -9 --force --keep "$f"
	fi
done
