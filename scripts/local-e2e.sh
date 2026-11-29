#!/usr/bin/env bash
# Full local reproduction with no faucet: Shanghai anvil, mock tUSD8, every contract, Vigil, the web app,
# then the live attack demo. Asserts the attacker received 0 and the agent was demoted.
#   bash scripts/local-e2e.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
OUT=${E2E_OUT:-$ROOT/.e2e}
mkdir -p "$OUT"

# anvil's well-known dev keys (local only)
K0=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # deployer / funder
K1=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d   # scanner
K2=0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a   # relayer
K3=0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6   # demo owner
K4=0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a   # Scout's session key
K5=0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba   # shop seed
ATTACKER=0x976EA74026E726554dB657fA54763abd0C3a0aa9

# Each service runs in its own process group (setsid), so cleanup kills npx/tsx/node children too.
PGIDS=()
start() { setsid bash -c "$1" > "$2" 2>&1 & PGIDS+=($!); }
cleanup() { for g in "${PGIDS[@]:-}"; do [ -n "$g" ] && kill -- -"$g" 2>/dev/null || true; done; }
trap cleanup EXIT
if curl -s -m 2 http://127.0.0.1:3000 >/dev/null || curl -s -m 2 http://127.0.0.1:8787/health >/dev/null; then
  echo "ports 3000/8787 are busy: stop the old web/vigil processes first" >&2; exit 1
fi

start "anvil --hardfork shanghai --port 8545 --silent --block-time 1" "$OUT/anvil.log"
sleep 2

cd contracts
SCANNER=$(cast wallet address --private-key $K1)
LOCAL=1 SCANNER_ADDRESS=$SCANNER forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --legacy --private-key $K0 > "$OUT/deploy.log" 2>&1
DEP=deployments/31337.json
j() { node -e "console.log(require('./$DEP').$1)"; }
cd ..

cat > "$OUT/.env.local" <<ENV
AEVUM_RPC_URL=http://127.0.0.1:8545
CHAIN_ID=31337
EXPLORER_URL=http://localhost:8545
TUSD8_ADDRESS=$(cd contracts && j tusd8)
VAULT_ADDRESS=$(cd contracts && j vault)
LENS_ADDRESS=$(cd contracts && j lens)
TREES_ADDRESS=$(cd contracts && j trees)
VIGIL_REGISTRY_ADDRESS=$(cd contracts && j vigilRegistry)
VIGIL_CHECKOUT_ADDRESS=$(cd contracts && j vigilCheckout)
REPORT_VAULT_ADDRESS=$(cd contracts && j reportVault)
DEPLOY_BLOCK=0
DEPLOYER_PRIVATE_KEY=$K0
REFILL_PRIVATE_KEY=$K0
SCANNER_PRIVATE_KEY=$K1
RELAYER_PRIVATE_KEY=$K2
DEMO_OWNER_PRIVATE_KEY=$K3
DEMO_AGENT_PRIVATE_KEY=$K4
SHOP_SEED_PRIVATE_KEY=$K5
ATTACKER_ADDRESS=$ATTACKER
VIGIL_API_URL=http://127.0.0.1:8787
VIGIL_PORT=8787
VIGIL_DATA_DIR=$OUT/vigil-data
BLOCKSCOUT_API_URL=
NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000
DEMO_USE_LLM=${DEMO_USE_LLM:-false}
ENV
set -a; source "$OUT/.env.local"; set +a

ENV_FILE="$OUT/.env.local" npx tsx scripts/setup-demo.ts | tee "$OUT/setup.log"
export DEMO_SESSION_ID=$(grep -oP 'DEMO_SESSION_ID=\K\d+' "$OUT/setup.log")

if [ "${E2E_BUILD_WEB:-}" = 1 ]; then
  (cd apps/web && NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_CHAIN_ID=31337 NEXT_PUBLIC_AEVUM_RPC_URL=http://127.0.0.1:8545 npx next build > "$OUT/web-build.log" 2>&1)
fi
start "cd apps/vigil && exec npx tsx src/main.ts" "$OUT/vigil.log"
start "cd apps/web && NEXT_TELEMETRY_DISABLED=1 exec npx next start -p 3000 -H 127.0.0.1" "$OUT/web.log"
for i in $(seq 1 90); do curl -sf http://127.0.0.1:8787/health >/dev/null && curl -sf http://127.0.0.1:3000/api/config >/dev/null && break; sleep 1; done

npx tsx scripts/verify-sources.ts contracts/deployments/31337.json | tee "$OUT/verify.log"

echo "waiting 61 s so the demo session is past the 60-second minimum age..."
sleep 61

curl -sN "http://127.0.0.1:3000/api/demo/run?mode=attack&approval=1" > "$OUT/demo.sse"
npx tsx scripts/check-e2e.ts "$OUT/demo.sse"

echo; echo "== MCP server (stdio) =="
(cd apps/agent && QUAESTOR_AGENT_KEY=$K4 QUAESTOR_SESSION_ID=$DEMO_SESSION_ID QUAESTOR_RELAYER_URL=http://127.0.0.1:3000/api/relay npx tsx test/mcp-smoke.ts)

echo; echo "== Proof run (every flow, real txs) =="
ENV_FILE="$OUT/.env.local" npx tsx scripts/proof-run.ts | tee "$OUT/proof.log"
n=$(grep -oP '^\d+(?= transactions)' "$OUT/proof.log" || echo 0)
echo "proof transactions: $n"
[ "$n" -ge 40 ] || { echo "FAIL  fewer than 40 proof transactions"; exit 1; }
echo "PASS  proof run"

if [ "${E2E_KEEP:-}" = 1 ]; then
  echo "stack is up: web http://127.0.0.1:3000 · vigil http://127.0.0.1:8787 · anvil :8545 (Ctrl+C to stop)"
  while true; do sleep 3600; done
fi
