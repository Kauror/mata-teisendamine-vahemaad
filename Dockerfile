ARG NODE_IMAGE=node:22.23.1-alpine3.23@sha256:8516dce0483394d5708d4b2ee6cacb79fb1d617ea4e2787c2120bcca92ce372e

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

FROM ${NODE_IMAGE} AS builder
WORKDIR /app
# The calendar version is derived from the last commit date, but .git is kept out
# of the build context, so the host computes it and passes it in. The build fails
# rather than shipping a wrong "last updated" date if this is missing.
ARG APP_VERSION
ENV APP_VERSION=${APP_VERSION}
ENV MATHS_GAME_DB_FILE=:memory:
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production
# The base image is digest-pinned, so it also pins whatever Alpine packages it
# was built with -- including OpenSSL, which node links against on Alpine. When
# an advisory lands, the upstream node image is rebuilt on its own schedule, and
# until it is, a newer digest carries the same vulnerable package: at the time of
# writing node:22-alpine3.23 had moved to 22.23.2 and still shipped
# libcrypto3 3.5.7-r0 against CVE-2026-14456. Take the security fix from Alpine
# directly instead of waiting. Deliberately named packages rather than a blanket
# `apk upgrade`, so this cannot quietly move anything else out from under the
# pinned digest, and it lives in the runner stage because that is the image that
# ships and the one the vulnerability gate scans.
# 15.11.2026: musl/musl-utils (CVE-2026-107891, fixed 1.2.5-r24) and zlib
# (CVE-2026-85091, fixed 1.3.2-r1) joined the list the same way.
# 3.12.2026: busybox, busybox-binsh and ssl_client (CVE-2026-140044, fixed
# 1.37.0-r31).
RUN apk upgrade --no-cache libcrypto3 libssl3 musl musl-utils zlib busybox busybox-binsh ssl_client
# npm, Corepack and Yarn are build tools and are not used by the runtime entry
# point. Removing them keeps their transitive packages out of the production
# image and reduces both its attack surface and vulnerability noise.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v1.22.22 \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/pnpm /usr/local/bin/pnpx \
    && mkdir -p /data \
    && chown node:node /data /app
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/src ./src
# The verified startup workflow (tsx scripts/verified-start.ts) runs at
# container boot: it asserts auth config, backs up and verifies the
# SQLite database, then launches Next. Its scripts must exist in the image.
COPY --from=builder --chown=node:node /app/scripts ./scripts
# Ownership is set on each COPY above rather than with a final `chown -R`: a
# recursive chown in its own layer stores a second copy of every file it touches
# (about 0.9 GB here: .next, node_modules, src), doubling the image for no change
# in the result. The container runs read-only and writes only to /data anyway.
USER node
EXPOSE 3000
CMD ["./node_modules/.bin/tsx", "scripts/verified-start.ts"]
