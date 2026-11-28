# syntax=docker/dockerfile:1
#
# The Numen web demo, built and served with Docker. Build from the top of the
# repository:
#
#   docker build -f web/Dockerfile -t numen-web .
#   docker run --rm -p 8080:80 numen-web
#
# then open http://localhost:8080. To host it with HTTPS (browsers only allow
# the microphone over HTTPS or on localhost), see web/server/Caddyfile.
# docker.sh does all this for you, and also uses the `dev` stage to run
# build.sh, test.sh or a shell with your checkout mounted.
#
# Stages:
#   toolchain   Go, Emscripten and the C/C++ build tools
#   dev         toolchain plus Playwright with Chromium, for the tests
#   vosk        vosk.js and vosk.wasm (slow, but cached until vosk-wasm/ changes)
#   model       the speech model, downloaded and compressed (cached)
#   app         numen and the page, i.e. web/dist
#   server      Caddy serving web/dist (the default)

FROM golang:1.24-bookworm AS toolchain

RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		autoconf automake libtool cmake make python3 unzip xz-utils brotli \
	&& rm -rf /var/lib/apt/lists/*

# Emscripten, pinned to the version vosk-wasm/build.sh expects. emsdk includes
# Node, which the tests also use.
ARG EMSDK_VERSION=7.0.1
RUN git clone --depth 1 https://github.com/emscripten-core/emsdk.git /opt/emsdk \
	&& /opt/emsdk/emsdk install "$EMSDK_VERSION" \
	&& /opt/emsdk/emsdk activate "$EMSDK_VERSION" \
	&& node="$(find /opt/emsdk/node -path '*/bin/node' | head -n 1)" \
	&& ln -s "$(dirname "$(dirname "$node")")" /opt/emsdk/node/current \
	&& rm -rf /opt/emsdk/downloads
ENV EMSDK=/opt/emsdk \
	EM_CONFIG=/opt/emsdk/.emscripten \
	PATH=/opt/emsdk:/opt/emsdk/upstream/emscripten:/opt/emsdk/node/current/bin:$PATH

# Precompile the Emscripten system libraries the build uses (libc++ with
# WebAssembly exceptions, among others), then let any user write to the cache,
# since docker.sh runs the dev container as the calling user.
RUN printf 'int main() { try { throw 1; } catch (int) {} }\n' > /tmp/warm.cc \
	&& em++ -O3 -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 \
		/tmp/warm.cc -o /tmp/warm.js \
	&& rm /tmp/warm.* \
	&& chmod -R a+rwX /opt/emsdk/upstream/emscripten/cache

# Writable locations for an arbitrary user ID.
ENV HOME=/tmp \
	GOCACHE=/tmp/go-build \
	GOFLAGS=-buildvcs=false

WORKDIR /src/web


FROM toolchain AS dev

# Playwright and its Chromium, for test.sh.
ARG PLAYWRIGHT_VERSION=1.63.0
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright \
	NODE_PATH=/opt/emsdk/node/current/lib/node_modules
RUN npm install --global "playwright@$PLAYWRIGHT_VERSION" \
	&& playwright install --with-deps chromium \
	&& rm -rf /var/lib/apt/lists/* /root/.npm

CMD ["./build.sh"]


FROM toolchain AS vosk
COPY web/vosk-wasm/ /src/web/vosk-wasm/
RUN WORKDIR=/tmp/vosk-work ./vosk-wasm/build.sh /out \
	&& rm -rf /tmp/vosk-work


FROM toolchain AS model
COPY web/fetch-model.sh web/compress.sh /src/web/
RUN ./fetch-model.sh /out && ./compress.sh /out


FROM toolchain AS app
COPY numen/ /src/numen/
COPY web/ /src/web/
COPY --from=vosk /out/ /src/web/dist/
COPY --from=model /out/ /src/web/dist/
# The version numen reports; docker.sh passes `git describe`.
ARG NUMEN_VERSION=web
RUN NUMEN_VERSION="$NUMEN_VERSION" ./build.sh && ./compress.sh dist


FROM caddy:2.11-alpine AS server
COPY web/server/Caddyfile /etc/caddy/Caddyfile
COPY --from=app /src/web/dist/ /srv/
# Caddy listens on 80, and on 443 (and 443/udp for HTTP/3) too when
# SITE_ADDRESS is a domain name. It keeps certificates in /data, which is worth
# a volume.
EXPOSE 80 443 443/udp
