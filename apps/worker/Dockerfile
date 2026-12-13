# =============================================================================
# Production Dockerfile for Worker - Optimized for 1GB RAM / 1 CPU
# =============================================================================

# Stage 1: Build native modules
FROM node:24-alpine AS builder
WORKDIR /app

# Install build tools needed for native modules (better-sqlite3)
RUN apk add --no-cache git python3 make g++ && \
    git config --global url."https://github.com/".insteadOf "git@github.com:" && \
    git config --global url."https://github.com/".insteadOf "ssh://git@github.com/"

# Install pnpm
RUN npm install -g pnpm

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/worker/package.json ./apps/worker/
COPY packages/shared/package.json ./packages/shared/

# Install production dependencies
RUN pnpm install --prod --frozen-lockfile

# Rebuild better-sqlite3 for container architecture
RUN cd node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3 && npm run build-release

# Copy prisma schema and generate client
COPY apps/worker/prisma ./apps/worker/prisma
WORKDIR /app/apps/worker
RUN pnpm exec prisma generate
WORKDIR /app

# Stage 2: Production runtime (minimal)
FROM node:24-alpine AS production
WORKDIR /app

# Minimal runtime dependencies
RUN apk add --no-cache ca-certificates && \
    rm -rf /var/cache/apk/*

ENV NODE_ENV=production

# Copy node_modules with pre-built native modules from builder
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/worker/node_modules ./apps/worker/node_modules 2>/dev/null || true

# Copy pre-built application
COPY apps/worker/dist ./apps/worker/dist
COPY apps/worker/prisma ./apps/worker/prisma
COPY packages/shared/dist ./packages/shared/dist
COPY packages/shared/package.json ./packages/shared/

# Copy package.json files for module resolution
COPY package.json ./
COPY apps/worker/package.json ./apps/worker/

# Create temp directories for processing
RUN mkdir -p /data /app/media /app/temp/audio /app/temp/images

# Create non-root user
RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001
RUN chown -R nodejs:nodejs /app /data
USER nodejs

WORKDIR /app/apps/worker
CMD ["node", "--max-old-space-size=192", "--optimize-for-size", "--gc-interval=100", "dist/main.js"]
