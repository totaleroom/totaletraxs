# ==============================================================================
# Totale Traxs — Multi-Stage Production Dockerfile
# Tuned for Debian 13 (Trixie) VPS · 2 vCPU / 8 GB RAM · Dokploy & Docker Compose
# ==============================================================================

# --- Stage 1: Build Frontend SPA Bundle (dist/) ---
FROM node:22-slim AS builder

WORKDIR /app

# Install full dependency tree (including devDependencies for Vite & TypeScript build)
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

# Copy application source & build configuration
COPY tsconfig.json vite.config.ts index.html metadata.json ./
COPY firebase-applet-config.json* ./
COPY public ./public
COPY src ./src
COPY server.ts ./
COPY server ./server

# Build production static assets into /app/dist
RUN npm run build

# --- Stage 2: Minimal Non-Root Production Runtime ---
FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    NODE_OPTIONS="--max-old-space-size=1536"

# Install production dependencies only
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev --no-audit --no-fund; fi \
 && npm cache clean --force

# Copy compiled frontend bundle & server TypeScript entrypoints (Node 22 native strip-types)
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/lib ./src/lib
COPY --from=builder /app/src/types ./src/types
COPY --from=builder /app/package.json ./package.json

# Ensure non-root ownership and switch to unprivileged node user
RUN chown -R node:node /app
USER node

EXPOSE 3000

# Container-native healthcheck without curl/wget image bloat
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.ts"]
