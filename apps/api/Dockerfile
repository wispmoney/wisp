# Built from the repository root. `@wisp/contracts` is a `file:../../packages/contracts` dependency, so it sits two
# levels above the app directory here too.
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS builder
WORKDIR /usr/src/app

RUN apk add --no-cache python3 make g++

COPY packages/contracts/package.json packages/contracts/tsconfig.json /usr/packages/contracts/
COPY packages/contracts/src/ /usr/packages/contracts/src/
COPY apps/api/package*.json ./
RUN npm ci

COPY apps/api/tsconfig*.json ./
COPY apps/api/src/ ./src/
COPY apps/api/scripts/ ./scripts/
COPY apps/api/nest-cli.json ./
RUN npm run build

FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS runtime-dependencies

RUN apk add --no-cache python3 make g++

WORKDIR /usr/src/app

COPY --from=builder /usr/packages/contracts/package.json /usr/packages/contracts/
COPY --from=builder /usr/packages/contracts/dist/ /usr/packages/contracts/dist/
COPY apps/api/package*.json ./
RUN node -e 'require("node:fs").writeFileSync("/tmp/dev-dependencies.json", JSON.stringify(Object.keys(require("./package.json").devDependencies)))' \
    && npm pkg delete devDependencies \
    && npm install --package-lock-only --ignore-scripts \
    && npm ci --omit=dev --omit=peer

COPY --from=builder --chown=node:node /usr/src/app/dist ./dist

FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS runtime

# Without NODE_ENV the config falls back to development, which this image has no env file for.
ENV NODE_ENV=production

RUN apk add --no-cache curl libstdc++

WORKDIR /usr/src/app

COPY --from=runtime-dependencies --chown=node:node /usr/src/app/ ./
COPY --from=runtime-dependencies --chown=node:node /usr/packages/ /usr/packages/
COPY --from=runtime-dependencies /tmp/dev-dependencies.json /tmp/dev-dependencies.json
# ops/wisp-staging-copy.sh copies /usr/src/app/wisp-staging-copy.sql out of the running API, so the rules match the released schema.
COPY apps/api/wisp-staging-copy.sql ./wisp-staging-copy.sql
COPY apps/api/scripts/runtime-image-smoke.js /tmp/runtime-image-smoke.js
RUN node /tmp/runtime-image-smoke.js \
    && rm /tmp/dev-dependencies.json /tmp/runtime-image-smoke.js

# The commit this image is built from; error events carry it as their release. Set last, so a new commit reuses
# every cached layer above.
ARG IMAGE_REVISION=
ENV IMAGE_REVISION=$IMAGE_REVISION

USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD curl -f "http://localhost:3000/health" || exit 1

CMD ["node", "dist/src/main.js"]
