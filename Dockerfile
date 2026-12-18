# Base image
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base

# 1. Install all dependencies (incl. dev) for building.
FROM base AS deps
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# 2. Build the source.
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG REQUIRE_CMS_CLASSES=false
ARG CMS_CLASSES_SHA256=committed
RUN --mount=type=secret,id=cms-classes REQUIRE_CMS_CLASSES=$REQUIRE_CMS_CLASSES CMS_CLASSES_SHA256=$CMS_CLASSES_SHA256 npm run build

# 3. Production dependencies only (drops eslint/prettier/typescript/etc.).
FROM base AS prod-deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# 4. Minimal runtime image, running as an unprivileged user.
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4321
ENV HOST=0.0.0.0
ARG RELEASE_ID=local
ENV RELEASE_ID=$RELEASE_ID
LABEL org.opencontainers.image.revision=$RELEASE_ID

# Don't run production as root.
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 astro

COPY --from=prod-deps --chown=astro:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=astro:nodejs /app/dist ./dist
COPY --from=builder --chown=astro:nodejs /app/package.json ./package.json

USER astro

EXPOSE 4321

# Readiness probe: render a content page, including its CMS dependencies.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4321)+'/en').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"

CMD ["node", "./dist/server/entry.mjs"]
