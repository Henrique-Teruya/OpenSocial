# Build the native binaries on the oldest supported glibc baseline.
FROM node:24-bookworm-slim AS node
FROM rust:1-bookworm AS build
ENV CARGO_BUILD_JOBS=2 JOBS=2 NEXT_TELEMETRY_DISABLED=1
COPY --from=node /usr/local/ /usr/local/
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential curl ca-certificates libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
    librsvg2-dev libssl-dev libdigest-sha-perl pkg-config && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY desktop/Cargo.toml desktop/Cargo.lock desktop/build.rs desktop/tauri.conf.json desktop/
COPY desktop/src desktop/src
COPY desktop/ui desktop/ui
COPY desktop/icons desktop/icons
RUN cargo build --locked --release --manifest-path desktop/Cargo.toml
COPY desktop/install/media.sh desktop/install/media.sh
RUN if ! pkg-config --exists zlib; then apt-get update && apt-get install -y --no-install-recommends zlib1g-dev && rm -rf /var/lib/apt/lists/*; fi
RUN bash desktop/install/media.sh /opt/media
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
ARG OPENSOCIAL_AUTH_URL
ARG OPENSOCIAL_AUTH_NETWORKS
ARG TIKTOK_POSTING
ARG TIKTOK_VIDEO_LIST
ARG TIKTOK_USER_STATS
RUN curl -fsSL --retry 3 "https://raw.githubusercontent.com/nodejs/node/$(node --version)/LICENSE" -o /tmp/Node-LICENSE && \
    OPENSOCIAL_NODE_LICENSE=/tmp/Node-LICENSE OPENSOCIAL_MEDIA_BIN=/opt/media/bin node desktop/package.mjs && \
    bash desktop/install/linux.sh

FROM debian:bookworm-slim AS installed
COPY --from=build /src/desktop/dist/*.deb /candidate/
WORKDIR /smoke
COPY desktop/smoke.mjs ./desktop/smoke.mjs
COPY apps/site/assets/entre-picos.mp4 ./apps/site/assets/entre-picos.mp4
RUN apt-get update && apt-get install -y --no-install-recommends /candidate/*.deb && rm -rf /var/lib/apt/lists/* && \
    ldd /usr/lib/opensocial/opensocial-desktop >/tmp/desktop-libraries && ! grep -q 'not found' /tmp/desktop-libraries
RUN useradd --create-home tester
USER tester
RUN OPENSOCIAL_TEST_CLI=/usr/bin/opensocial /usr/lib/opensocial/runtime/bin/node desktop/smoke.mjs && \
    opensocial skills read opensocial-tt-caption-writer >/dev/null && opensocial docs read publish --lang pt-BR >/dev/null
USER root
RUN dpkg --remove opensocial-desktop && test ! -e /usr/bin/opensocial

FROM scratch AS artifact
COPY --from=installed /candidate/ /
