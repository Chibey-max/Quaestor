# Vigil worker: Node 22 + Python (Slither). Build from the repo root:
#   docker build -f apps/vigil/Dockerfile -t quaestor-vigil .
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-venv ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/slither && /opt/slither/bin/pip install --no-cache-dir slither-analyzer==0.11.3 solc-select==1.1.0 \
 && /opt/slither/bin/solc-select install 0.8.24 0.8.20 0.8.26 && /opt/slither/bin/solc-select use 0.8.24
ENV PATH="/opt/slither/bin:${PATH}" SLITHER_ENABLED=true NODE_ENV=production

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
CMD ["npx", "tsx", "src/main.ts"]
