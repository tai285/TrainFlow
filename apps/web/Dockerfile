# Build context is the repository root:  docker build -f apps/web/Dockerfile .
FROM node:24-bookworm-slim
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter web...

COPY apps/web apps/web
# next.config.ts bakes the API address into the proxy rewrite at build time.
ARG API_ORIGIN=http://api:4000
ENV API_ORIGIN=$API_ORIGIN NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter web build

WORKDIR /repo/apps/web
ENV NODE_ENV=production
EXPOSE 3000
# Next writes its runtime cache under .next/cache, so that one folder belongs to the unprivileged user.
RUN mkdir -p .next/cache && chown -R node:node .next/cache
USER node
CMD ["node_modules/.bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]
