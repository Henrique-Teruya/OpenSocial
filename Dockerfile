FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV INTERNAL_API_URL=http://api:4100
RUN npm run typecheck && npm run build && rm -rf apps/web/.next/cache

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 BIND_HOST=0.0.0.0 DATA_DIR=/app/.data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps ./apps
COPY --from=build /app/packages ./packages
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/package.json /app/README.md /app/LICENSE ./
COPY --from=build /app/tools ./tools
COPY --from=build /app/docs ./docs
RUN mkdir -p /app/.data && chown node:node /app/.data
USER node
CMD ["npm","run","api"]

