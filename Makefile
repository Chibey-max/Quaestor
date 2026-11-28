# Quaestor. Aevum needs legacy txs and the Shanghai EVM; every target here respects both.
include $(wildcard .env)
export

.PHONY: install build test redteam fork deploy deploy-local verify-sources setup-demo e2e vigil web scout mcp abis

install:
	pnpm install
	git submodule update --init --recursive

build:
	cd contracts && forge build && node ../scripts/check-shanghai.mjs out
	node scripts/export-abis.mjs

abis:
	node scripts/export-abis.mjs

test: build
	cd contracts && forge test
	pnpm -r --if-present test
	pnpm redteam

redteam:
	pnpm redteam

## Local anvil fork of Aevum with the Shanghai hardfork (plain anvil would hide Cancun opcodes).
fork:
	anvil --fork-url $(AEVUM_RPC_URL) --hardfork shanghai --chain-id 44005

## Fork tests against real tUSD8 (run on your machine; needs the Aevum RPC).
fork-test:
	cd contracts && forge test --match-contract Fork -vv

deploy: build
	cd contracts && forge script script/Deploy.s.sol --rpc-url $(AEVUM_RPC_URL) --broadcast --legacy --private-key $(DEPLOYER_PRIVATE_KEY)
	@echo "Copy contracts/deployments/44005.json addresses into .env (VAULT_ADDRESS, ...), then: make verify-sources setup-demo"

deploy-local: build
	cd contracts && LOCAL=1 forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --legacy --private-key $(DEPLOYER_PRIVATE_KEY)

verify-sources:
	pnpm tsx scripts/verify-sources.ts

setup-demo:
	pnpm tsx scripts/setup-demo.ts

## Whole stack locally with no faucet: anvil, mock tUSD8, contracts, Vigil, web, and the attack demo.
e2e: build
	cd apps/web && npx next build
	bash scripts/local-e2e.sh

vigil:
	pnpm vigil

web:
	pnpm web

scout:
	pnpm scout -- --attack

mcp:
	pnpm mcp
