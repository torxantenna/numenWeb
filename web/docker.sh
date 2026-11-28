#!/bin/sh
# Builds, tests or serves the Numen web demo with Docker, so you only need
# Docker:
#
#   ./docker.sh          build into web/dist (same as ./build.sh)
#   ./docker.sh test     run ./test.sh
#   ./docker.sh shell    open a shell in the build environment
#   ./docker.sh serve    build the server image and serve the demo on
#                        http://localhost:8080 (set PORT to change it)
#
# build, test and shell mount the repository into the container, so the
# results and the vosk-wasm/work cache end up in your checkout, owned by you.
# serve builds everything inside Docker (see Dockerfile) into an image named
# numen-web, which you can also run or push elsewhere. Set DOCKER_RUN_ARGS to
# pass extra options to `docker run`.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"

tty=""
[ -t 0 ] && [ -t 1 ] && tty=-it

case "${1:-build}" in
build) cmd=./build.sh ;;
test) cmd=./test.sh ;;
shell) cmd=bash ;;
serve)
	image="${IMAGE:-numen-web}"
	version="$(git -C "$ROOT" describe --long --abbrev=12 --tags --dirty 2>/dev/null || echo web)"
	docker build -t "$image" --build-arg NUMEN_VERSION="$version" -f "$HERE/Dockerfile" "$ROOT"
	echo "Serving on http://localhost:${PORT:-8080}"
	# shellcheck disable=SC2086
	exec docker run --rm $tty -p "${PORT:-8080}:80" ${DOCKER_RUN_ARGS:-} "$image"
	;;
*)
	echo "usage: $0 [build|test|shell|serve]" >&2
	exit 2
	;;
esac

image="${IMAGE:-numen-web-dev}"
# The dev stage needs no build context, so don't send the checkout to the
# Docker daemon.
docker build -t "$image" --target dev - < "$HERE/Dockerfile"
# shellcheck disable=SC2086
exec docker run --rm $tty --user "$(id -u):$(id -g)" \
	-v "$ROOT:/src" -w /src/web ${DOCKER_RUN_ARGS:-} "$image" $cmd
