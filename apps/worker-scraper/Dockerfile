# ── Builder ──────────────────────────────────────────────────────────
FROM node:22.23.4-slim AS builder

WORKDIR /app

# Copy entire monorepo (filtered by .dockerignore)
COPY . .

# Install all workspace dependencies and build the repo
RUN npm ci --ignore-scripts
RUN npm run build
RUN npm prune --omit=dev --workspaces --include-workspace-root --ignore-scripts

RUN sh scripts/runtime/assemble-container.sh

# ── Runtime ─────────────────────────────────────────────────────────
# Playwright base image includes Chromium and system dependencies. It installs its own Node, 24 as
# of Playwright 1.64, so this stage runs a different major than the 22 that .nvmrc pins and CI tests.
FROM mcr.microsoft.com/playwright:v1.64.1-noble

WORKDIR /app

# Keep the apt fix and update the affected Ubuntu packages in the pinned Playwright image.
RUN apt-get update -o APT::Update::Error-Mode=any \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --no-remove --only-upgrade \
        apt libapt-pkg6.0t64 dbus dbus-bin dbus-daemon dbus-session-bus-common \
        dbus-system-bus-common dbus-user-session libdbus-1-3 libc-bin libc6 login passwd \
    && rm -rf /var/lib/apt/lists/*

# Remove package managers from the runtime image; the container only needs Node.js to start the worker.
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

COPY --chown=pwuser:pwuser --from=builder /runtime /app

ENV NODE_ENV=production
ENV PLAYWRIGHT_HEADLESS=true

USER pwuser

CMD ["node", "apps/worker-scraper/dist/main.js"]
