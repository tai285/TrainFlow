# Build context is the repository root:  docker build -f apps/api/Dockerfile .
FROM node:24-bookworm-slim
RUN corepack enable
WORKDIR /repo

# Dependencies first, so editing source does not reinstall them.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter api...

COPY apps/api apps/api
RUN pnpm --filter api exec prisma generate && pnpm --filter api build

WORKDIR /repo/apps/api
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
# Runs as the unprivileged "node" user. The code is read-only to it, and nothing needs pnpm or the network at runtime.
USER node
CMD ["node", "dist/main.js"]
