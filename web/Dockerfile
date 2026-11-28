# Build environment for the Numen web demo: Go, Emscripten, the C/C++ build
# tools that Vosk's dependencies need, and Playwright with Chromium for the
# browser test. The repository is mounted at /src at run time; see docker.sh,
# which builds this image and runs build.sh or test.sh in it.

FROM golang:1.24-bookworm

RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		autoconf automake libtool cmake make python3 unzip xz-utils \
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
# since docker.sh runs the container as the calling user.
RUN printf 'int main() { try { throw 1; } catch (int) {} }\n' > /tmp/warm.cc \
	&& em++ -O3 -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 \
		/tmp/warm.cc -o /tmp/warm.js \
	&& rm /tmp/warm.* \
	&& chmod -R a+rwX /opt/emsdk/upstream/emscripten/cache

# Playwright and its Chromium, for test.sh.
ARG PLAYWRIGHT_VERSION=1.63.0
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright \
	NODE_PATH=/opt/emsdk/node/current/lib/node_modules
RUN npm install --global "playwright@$PLAYWRIGHT_VERSION" \
	&& playwright install --with-deps chromium \
	&& rm -rf /var/lib/apt/lists/* /root/.npm

# Writable locations for an arbitrary user ID.
ENV HOME=/tmp \
	GOCACHE=/tmp/go-build \
	GOFLAGS=-buildvcs=false

WORKDIR /src/web
CMD ["./build.sh"]
