# ── Builder ──────────────────────────────────────────────────────────
FROM node:22.23.4-slim AS builder

WORKDIR /app

# Copy entire monorepo (filtered by .dockerignore)
COPY . .

# Install all workspace dependencies and build the repo
RUN npm ci --ignore-scripts
RUN npm run build
RUN npm prune --omit=dev --workspaces --include-workspace-root --ignore-scripts

# Assemble a curated runtime tree so the final image does not carry the full repo.
RUN mkdir -p /runtime/apps /runtime/packages \
    && cp package.json package-lock.json /runtime/ \
    && cp -R node_modules /runtime/node_modules \
    && find apps -mindepth 1 -maxdepth 1 -type d -print0 | while IFS= read -r -d '' dir; do \
      mkdir -p "/runtime/$dir"; \
      cp "$dir/package.json" "/runtime/$dir/package.json"; \
      if [ -d "$dir/dist" ]; then cp -R "$dir/dist" "/runtime/$dir/dist"; fi; \
    done \
    && find packages -mindepth 1 -maxdepth 1 -type d -print0 | while IFS= read -r -d '' dir; do \
      mkdir -p "/runtime/$dir"; \
      cp "$dir/package.json" "/runtime/$dir/package.json"; \
      if [ -d "$dir/dist" ]; then cp -R "$dir/dist" "/runtime/$dir/dist"; fi; \
    done

# ── Runtime ─────────────────────────────────────────────────────────
FROM node:22.23.4-slim

WORKDIR /app

# Apply Debian security fixes to the affected runtime packages and their matching libraries.
RUN apt-get update -o APT::Update::Error-Mode=any \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --no-remove --only-upgrade \
        bsdutils libblkid1 libmount1 libsmartcols1 libuuid1 mount util-linux util-linux-extra \
        libc-bin libc6 libpam-modules libpam-modules-bin libpam-runtime libpam0g \
        libzstd1 login passwd zlib1g \
    && rm -rf /var/lib/apt/lists/*

# Remove package managers from the runtime image; the container only needs Node.js to start the API.
RUN rm -rf \
    /usr/local/lib/node_modules/npm \
    /usr/local/lib/node_modules/corepack \
    /usr/local/lib/node_modules/yarn \
    /usr/lib/node_modules/npm \
    /usr/lib/node_modules/corepack \
    /usr/lib/node_modules/yarn \
    /opt/yarn-v* \
    /usr/local/bin/npm \
    /usr/local/bin/npx \
    /usr/local/bin/corepack \
    /usr/local/bin/yarn \
    /usr/local/bin/yarnpkg \
    /usr/bin/npm \
    /usr/bin/npx \
    /usr/bin/corepack \
    /usr/bin/yarn \
    /usr/bin/yarnpkg

COPY --chown=node:node --from=builder /runtime /app

ENV NODE_ENV=production
# The API listens on loopback unless told otherwise, and a published port only reaches a
# container process that listens on all interfaces.
ENV API_HOST=0.0.0.0

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:8080/health').then((r)=>process.exit(r.ok ? 0 : 1)).catch(()=>process.exit(1))"

USER node

CMD ["node", "apps/api/dist/main.js"]
