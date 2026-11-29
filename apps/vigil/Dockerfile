# Vigil worker: Node 22 + Python (Slither). Build from the repo root:
#   docker build -f apps/vigil/Dockerfile -t quaestor-vigil .
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-venv ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# solc for Slither comes straight from Solidity's GitHub releases: solc-select's version list
# (binaries.soliditylang.org) answers 403 to some cloud builders, which broke the build on Fly.
RUN python3 -m venv /opt/slither && /opt/slither/bin/pip install --no-cache-dir slither-analyzer==0.11.3 \
 && apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL -o /usr/local/bin/solc https://github.com/ethereum/solidity/releases/download/v0.8.24/solc-static-linux \
 && chmod +x /usr/local/bin/solc && solc --version
# Native solc for verification too: it runs in a child process, so a long compile never blocks the server
# (on a 0.1-CPU instance solc-js blocked health checks long enough to get the instance restarted).
ENV PATH="/opt/slither/bin:${PATH}" SLITHER_ENABLED=true NODE_ENV=production SOLC_PATH=/usr/local/bin/solc

RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/vigil ./apps/vigil
COPY redteam ./redteam
RUN pnpm install --frozen-lockfile --filter @quaestor/vigil... --prod=false

# Run as an unprivileged user; reports persist in /data.
RUN useradd -m vigil && mkdir -p /data && chown vigil /data
USER vigil
ENV VIGIL_DATA_DIR=/data VIGIL_PORT=8787
EXPOSE 8787
WORKDIR /app/apps/vigil
# boot.mjs starts Vigil, then re-verifies our contracts from verify-bundle.json once it is healthy.
CMD ["node", "boot.mjs"]
