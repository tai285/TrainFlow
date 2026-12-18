# Build context is the repository root:  docker build -f apps/worker/Dockerfile .
FROM node:24-bookworm-slim
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter worker...

COPY apps/worker apps/worker

WORKDIR /repo/apps/worker
ENV NODE_ENV=production
# Runs the TypeScript directly with tsx (no build step), as the unprivileged "node" user.
USER node
CMD ["node_modules/.bin/tsx", "src/main.ts"]
