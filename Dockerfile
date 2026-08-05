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

# node:22-alpine bundles npm 10, but this lockfile is authored by npm 11, and the
# two compute different trees: npm 10 reports esbuild@0.28.1 — tsx's nested copy —
# as "missing from lock file" and `npm ci` refuses outright. Pinning npm to the
# major version that wrote the lockfile is the fix. Regenerating the lock under
# npm 10 is not an option while local development runs npm 11, and dropping to
# `npm install` would give up reproducible builds.
RUN npm install -g npm@11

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

# This stage creates the SQLite file, so it MUST run as the same uid as the
# runtime. Running it as root produced a root-owned `menu-planner.db` inside a
# volume whose directory was nextjs-owned: the unprivileged app could open the
# file for reading — so previews worked — but every write failed with
# SQLITE_READONLY, surfacing in the UI as a generic "щось пішло не так" when
# saving a menu. A shared volume matches on uid, not username, so both stages
# must agree on 1001:1001.
RUN addgroup -g 1001 -S nodejs \
 && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /data \
 && chown -R nextjs:nodejs /data
USER nextjs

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
