#!/bin/sh
# Builds the machine that the imitation Git Bash runs in (app/apps/gitbash/): a
# small 32-bit Linux with bash and git, from Alpine Linux's packages, started in
# v86 and saved as it is once started, so that the page needn't start it:
#
#   vm/build-vm.sh OUTDIR
#
#   OUTDIR/vm/state.bin.br   the machine's state, compressed with Brotli
#   OUTDIR/vm/packages.txt   the packages in it, with their versions
#
# Alpine keeps only its packages' latest versions, so they can't be pinned: this
# takes those of the branch below, whose changes are only fixes. Alpine's
# package manager, and the keys that it checks the packages' signatures with,
# come from its release, which is pinned.
#
# Needs an x86-64 Linux machine, curl, tar, brotli and Node. It doesn't need
# root. Its files go in $WORKDIR/vm (default ./work/vm).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
CASTER_WEB="$(dirname "$HERE")"
OUT="$(mkdir -p "$1/vm" && cd "$1/vm" && pwd)"
WORK="${WORKDIR:-$CASTER_WEB/work}/vm"
ALPINE=https://dl-cdn.alpinelinux.org/alpine/v3.25
ALPINE_RELEASE=3.25.1
ALPINE_SHA256=b1382140c8e6c1b83d2aa7a1e2f1ea96d049110e9e75f79ea64af63ec0fa5a53
V86_REV=02983caf881d0f6b45552d112bf71487185ec33f
SEABIOS_SHA256=73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98
VGABIOS_SHA256=a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880

[ -d "$CASTER_WEB/node_modules/v86" ] || (cd "$CASTER_WEB" && npm install --silent)
rm -rf "$WORK"
mkdir -p "$WORK/host" "$WORK/root" "$WORK/kernel"

fetch() { # fetch URL SHA256 FILE
	curl --fail --location --silent --show-error -o "$3" "$1"
	echo "$2  $3" | sha256sum -c --quiet
}
fetch "https://raw.githubusercontent.com/copy/v86/$V86_REV/bios/seabios.bin" "$SEABIOS_SHA256" "$WORK/seabios.bin"
fetch "https://raw.githubusercontent.com/copy/v86/$V86_REV/bios/vgabios.bin" "$VGABIOS_SHA256" "$WORK/vgabios.bin"
fetch "$ALPINE/releases/x86_64/alpine-minirootfs-$ALPINE_RELEASE-x86_64.tar.gz" "$ALPINE_SHA256" "$WORK/alpine.tar.gz"
tar -xzf "$WORK/alpine.tar.gz" -C "$WORK/host" ./lib ./usr/lib ./sbin ./usr/sbin ./etc/apk ./usr/share/apk 2>/dev/null ||
	tar -xzf "$WORK/alpine.tar.gz" -C "$WORK/host"

# Alpine's package manager, run with Alpine's C library.
APK="$(ls "$WORK/host/sbin/apk" "$WORK/host/usr/sbin/apk" 2>/dev/null | head -n 1)"
apk() {
	"$WORK/host/lib/ld-musl-x86_64.so.1" --library-path "$WORK/host/lib:$WORK/host/usr/lib" "$APK" \
		--arch x86 --keys-dir "$WORK/keys" --repository "$ALPINE/main" --no-cache "$@"
}
# As a user, it can't give the files to root; save-state.mjs does.
USERMODE=--usermode
[ "$(id -u)" -ne 0 ] || USERMODE=
# The release has other architectures' keys too, by name in etc/apk/keys or
# usr/share/apk/keys.
mkdir "$WORK/keys"
find "$WORK/host/etc/apk/keys" "$WORK/host/usr/share/apk/keys" -name '*.rsa.pub' -type f -exec cp {} "$WORK/keys/" \; 2>/dev/null || true

# shellcheck disable=SC2086
apk --root "$WORK/root" --initdb $USERMODE --no-scripts --quiet add \
	busybox bash git grep less ncurses-terminfo-base
apk --root "$WORK/root" list --installed 2>/dev/null | sed 's/ .*//' | sort > "$OUT/packages.txt"
apk --root "$WORK/root" fetch --quiet --output "$WORK/kernel" linux-virt
basename "$WORK"/kernel/linux-virt-*.apk .apk >> "$OUT/packages.txt"
tar -xzf "$WORK"/kernel/linux-virt-*.apk -C "$WORK/kernel" boot/vmlinuz-virt 2>/dev/null

# Leave out what git needs only for the network, which the machine doesn't have,
# and the package database.
(
	cd "$WORK/root"
	rm -rf usr/libexec/git-core/git-http-* usr/libexec/git-core/git-remote-http* \
		usr/libexec/git-core/git-remote-ftp* usr/libexec/git-core/git-imap-send usr/bin/git-shell \
		usr/bin/scalar lib/apk usr/lib/apk etc/apk var/cache
	for lib in crypto ssl curl unistring brotli nghttp2 cares psl idn2 zstd; do
		rm -f usr/lib/lib"$lib"*
	done
)
cp "$HERE/init" "$WORK/root/init"
cp "$HERE/seed.sh" "$WORK/root/seed.sh"
cp "$HERE/bashrc" "$WORK/root/etc/bashrc-git"
chmod 755 "$WORK/root/init" "$WORK/root/seed.sh"

node "$HERE/save-state.mjs" "$WORK/kernel/boot/vmlinuz-virt" "$WORK/root" "$WORK" "$WORK/state.bin"
brotli --quality=11 --lgwin=24 --force --stdout "$WORK/state.bin" > "$OUT/state.bin.br"
ls -l "$WORK/state.bin" "$OUT/state.bin.br"
