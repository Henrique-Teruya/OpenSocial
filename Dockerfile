# The installers' minimal FFmpeg covers metadata and poster frames without Debian's full media stack.
FROM debian:bookworm-slim AS media
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential curl ca-certificates xz-utils zlib1g-dev && rm -rf /var/lib/apt/lists/*
COPY desktop/install/media.sh /tmp/media.sh
RUN bash /tmp/media.sh /opt/media

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV INTERNAL_API_URL=http://api:4100
RUN npm run typecheck && npm run build && rm -rf apps/web/.next/cache

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=media /opt/media/bin/ /usr/local/bin/
COPY --from=media /opt/media/FFmpeg-LICENSE /usr/local/share/doc/ffmpeg/
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 BIND_HOST=0.0.0.0 DATA_DIR=/app/.data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps ./apps
COPY --from=build /app/packages ./packages
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/package.json /app/README.md /app/LICENSE ./
COPY --from=build /app/skills ./skills
COPY --from=build /app/docs ./docs
RUN mkdir -p /app/.data && chown node:node /app/.data
USER node
CMD ["npm","run","api"]

