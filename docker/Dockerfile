# ─────────────────────────────────────────────────────────────────────────────
# Recurrsive API Server
#
# Stage 1 (builder): install, build the server and what it hands out to a
#                    person's own computer (the command line, and the server
#                    and dashboard it opens there), then `pnpm deploy` a
#                    self-contained production bundle.
# Stage 2 (runner):  that bundle only, as a non-root user.
# ─────────────────────────────────────────────────────────────────────────────

FROM node:22-alpine AS builder

RUN corepack enable && corepack prepare pnpm@9.14.4 --activate
# tree-sitter and better-sqlite3 are native modules
RUN apk add --no-cache python3 make g++ git

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm exec turbo build --filter=@recurrsive/installed... --filter=@recurrsive/dashboard
RUN pnpm --filter=@recurrsive/server deploy --prod /out
# All of it for one computer, as this server hands it out to whoever runs its installer (apps/server/install).
# The commit is said here and not before: what is above is built the same for every one.
ARG GIT_SHA=""
RUN GIT_SHA=$GIT_SHA node scripts/packages.mjs bundle /out/install/archive

FROM node:22-alpine AS runner

# git: cloning repositories for analysis; libstdc++: native modules
RUN apk add --no-cache libstdc++ git

RUN addgroup --system --gid 1001 recurrsive && \
    adduser --system --uid 1001 recurrsive

WORKDIR /app
COPY --from=builder --chown=recurrsive:recurrsive /out ./

RUN mkdir -p /tmp/recurrsive-repos /app/data && \
    chown recurrsive:recurrsive /tmp/recurrsive-repos /app/data

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health',(r)=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

# The commit the image is built from: `--build-arg GIT_SHA=$(git rev-parse HEAD)` (EasyPanel passes it itself).
# The server reports it at /health, so a deploy can be checked against the commit that was asked for.
ARG GIT_SHA=""
ENV RECURRSIVE_BUILD_COMMIT=$GIT_SHA

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

USER recurrsive
EXPOSE 3000
CMD ["node", "dist/bin.js"]
