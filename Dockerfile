# syntax=docker/dockerfile:1
#
# Multi-stage build producing two useful targets:
#   runtime  — the Next.js standalone server (small, no dev dependencies)
#   migrator — the same source with full dependencies, used to apply migrations
#              as an explicit step (SPEC §1: never "on the fly" from the app)

# --- dependencies ----------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# --- build -----------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache libc6-compat
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# --- migrator --------------------------------------------------------------
# Keeps dev dependencies so drizzle's migrator and tsx are available. Run as a
# one-shot container; see the `migrate` service in docker-compose.yml.
FROM build AS migrator
ENV NODE_ENV=production
CMD ["npx", "tsx", "src/db/migrate.ts"]

# --- runtime ---------------------------------------------------------------
FROM node:22-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache libc6-compat

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -g 1001 -S nodejs \
 && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /data \
 && chown -R nextjs:nodejs /data

COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

# Next writes its own minimal server into the standalone bundle.
CMD ["node", "server.js"]
