# apps/api/docs/migrations-and-image.md, "Image": `@wisp/contracts` sits two levels above the app directory.
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS builder
WORKDIR /usr/src/app

RUN apk add --no-cache python3 make g++

COPY packages/contracts/package.json packages/contracts/tsconfig.json /usr/packages/contracts/
COPY packages/contracts/src/ /usr/packages/contracts/src/
COPY apps/api/package*.json ./
COPY apps/api/scripts/link-contracts-peers.mjs ./scripts/
RUN npm ci

COPY apps/api/tsconfig*.json ./
COPY apps/api/src/ ./src/
COPY apps/api/scripts/ ./scripts/
COPY apps/api/nest-cli.json ./
RUN npm run build

FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime-dependencies

RUN apk add --no-cache python3 make g++

WORKDIR /usr/src/app

COPY --from=builder /usr/packages/contracts/package.json /usr/packages/contracts/
COPY --from=builder /usr/packages/contracts/dist/ /usr/packages/contracts/dist/
COPY apps/api/package*.json ./
COPY apps/api/scripts/link-contracts-peers.mjs ./scripts/
RUN node -e 'require("node:fs").writeFileSync("/tmp/dev-dependencies.json", JSON.stringify(Object.keys(require("./package.json").devDependencies)))' \
    && npm pkg delete devDependencies \
    && npm install --package-lock-only --ignore-scripts \
    && npm ci --omit=dev --omit=peer

COPY --from=builder --chown=node:node /usr/src/app/dist ./dist

FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime

ENV NODE_ENV=production

RUN apk add --no-cache curl libstdc++

WORKDIR /usr/src/app

COPY --from=runtime-dependencies --chown=node:node /usr/src/app/ ./
COPY --from=runtime-dependencies --chown=node:node /usr/packages/ /usr/packages/
COPY --from=runtime-dependencies /tmp/dev-dependencies.json /tmp/dev-dependencies.json
COPY apps/api/wisp-staging-copy.sql ./wisp-staging-copy.sql
COPY apps/api/scripts/runtime-image-smoke.js /tmp/runtime-image-smoke.js
RUN node /tmp/runtime-image-smoke.js \
    && rm /tmp/dev-dependencies.json /tmp/runtime-image-smoke.js

# Docker: an ARG invalidates the cache of every layer after it.
ARG IMAGE_REVISION=
ENV IMAGE_REVISION=$IMAGE_REVISION

USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD curl -f "http://localhost:3000/health" || exit 1

CMD ["node", "dist/src/main.js"]
