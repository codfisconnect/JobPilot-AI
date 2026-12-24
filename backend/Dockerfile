# Pilot Mama backend — Google Cloud Run image.
# Build context is backend/ (see cloudbuild.yaml at repo root).
#
# Prisma strategy:
#   * `prisma generate` runs in both stages (build needs the client types,
#     runtime needs the generated client + CLI).
#   * `prisma migrate deploy` does NOT run on every container start by
#     default (concurrent Cloud Run instances would race). Migrations run
#     as a discrete step before traffic shifts: the Cloud Build migrate
#     step in cloudbuild.yaml, or a one-off Cloud Run Job using this image
#     with RUN_MIGRATIONS=true. See docs/operations/deploy-runbook.md.

# ---- Build stage -----------------------------------------------------------
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# ---- Runtime stage ---------------------------------------------------------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
# prisma is a runtime dependency so `migrate deploy` can run from this image.
RUN npm ci --omit=dev && npm cache clean --force

COPY prisma ./prisma
RUN npx prisma generate

COPY --from=build /app/dist ./dist
COPY scripts/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /app/storage \
  && chown -R node:node /app

USER node
# Cloud Run injects PORT (default 8080 there); env.ts defaults to 5000 locally.
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
