#!/bin/sh
# Builds or tests the Numen web demo inside Docker, so you only need Docker:
#
#   ./docker.sh          build into web/dist (same as ./build.sh)
#   ./docker.sh test     run ./test.sh
#   ./docker.sh shell    open a shell in the build environment
#
# The repository is mounted into the container, so the results and the
# vosk-wasm/work cache end up in your checkout, owned by you. Set
# DOCKER_RUN_ARGS to pass extra options to `docker run`.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
IMAGE="${IMAGE:-numen-web-builder}"

case "${1:-build}" in
build) cmd=./build.sh ;;
test) cmd=./test.sh ;;
shell) cmd=bash ;;
*)
	echo "usage: $0 [build|test|shell]" >&2
	exit 2
	;;
esac

# The Dockerfile needs no build context, so don't send the checkout (whose
# vosk-wasm/work directory gets large) to the Docker daemon.
docker build -t "$IMAGE" - < "$HERE/Dockerfile"

tty=""
[ -t 0 ] && [ -t 1 ] && tty=-it
# shellcheck disable=SC2086
exec docker run --rm $tty --user "$(id -u):$(id -g)" \
	-v "$ROOT:/src" -w /src/web ${DOCKER_RUN_ARGS:-} "$IMAGE" $cmd
