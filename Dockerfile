# ==============================================================================
# Totale Traxs — Multi-Stage Production Dockerfile (Bun + Hono + TanStack Start)
# Targets:
#   - vps2 (traxs.totale.web.id · SERVER_ROLE=app|full · PORT=3000)
#   - transit relay (transit.totale.web.id · SERVER_ROLE=transit · PORT=3090)
# ==============================================================================

FROM oven/bun:1-slim AS builder

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY .gitignore tsconfig.json vite.config.ts server.ts metadata.json ./
COPY server ./server
COPY public ./public
COPY src ./src

RUN bun run build \
 && CSS_HREF=$(grep -ohE '/assets/index-[^"]+\.css' dist/server/assets/*.js | head -n1) \
 && test -n "$CSS_HREF" \
 && test -f "dist/client${CSS_HREF}" \
 && test "$(ls -1 dist/client/fonts/*.woff2 | wc -l)" -eq 44 \
 && test -f dist/client/manifest.webmanifest \
 && test -f dist/client/sw.js \
 && test -f dist/client/theme-init.js \
 && test -f dist/client/src/assets/images/cover_architecture_studio_1796023044873.jpg

FROM oven/bun:1-slim AS prod-deps

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile \
 && rm -rf /root/.bun/install/cache

FROM oven/bun:1-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    SERVER_ROLE=app \
    TRUST_PROXY=1 \
    AUTH_DATA_DIR=/app/data

COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --chown=bun:bun package.json ./
COPY --from=builder --chown=bun:bun /app/dist ./dist
COPY --chown=bun:bun server.ts ./
COPY --chown=bun:bun server ./server
COPY --chown=bun:bun src/lib ./src/lib
COPY --chown=bun:bun src/types ./src/types

RUN mkdir -p /app/data && chown bun:bun /app /app/data

USER bun

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "server.ts"]
