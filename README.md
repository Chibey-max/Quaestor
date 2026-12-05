# Quaestor

**An agent wallet on QDay Aevum where AI agents earn their spending limits, and can't pay a contract that hasn't been checked.**

Built for Aevum Builder Challenge #1 (track: Native AI Assistants).

- **Live app:** [quaestor-live.vercel.app](https://quaestor-live.vercel.app) · console at [/app](https://quaestor-live.vercel.app/app)
- **Live demo, no wallet needed:** [quaestor-live.vercel.app/demo](https://quaestor-live.vercel.app/demo) → "Run the attack"
- **Vigil API:** [quaestor-vigil.onrender.com/health](https://quaestor-vigil.onrender.com/health)
- **Video (3 min):** [youtu.be/1KTguNMPHgM](https://youtu.be/1KTguNMPHgM)

You fund a vault in tUSD8 and give each AI agent a session. New agents start on probation with tiny limits. Clean payments raise their limits automatically; blocked attempts or rejected payments drop them (**Gradus**). Before an agent can pay any smart contract, **Vigil**, our paid AI risk scanner, rates that contract and writes the rating on-chain. The vault reads the rating and blocks, holds for review, or allows the payment. Agent purchases can be **held and captured on delivery**, like card payments.

## Measured on Aevum

From the proof run (`pnpm proof`, 2026-11-29): 37 real transactions on chain 44005, session #11. Full table: [docs/proof-44005.md](docs/proof-44005.md).

| Flow | Tx |
|---|---|
| Deposit (gasless, EIP-3009, relayer pays gas) | [0x2f61474d…](https://explorer-test.qday.info/tx/0x2f61474d8264784860b1a8dada81dad24b8dba6acd73fb7125ee5ec211fa3758) |
| Session created (demo ladder, timelock) | [0x3d8fa38b…](https://explorer-test.qday.info/tx/0x3d8fa38b7846a369c0fd5a5bc00d8655c391e686e0b68006e6dea63422e08829) |
| Clean payments: holds captured on delivery ×3 | [0xba07211e…](https://explorer-test.qday.info/tx/0xba07211e5d597908ef7c1b1bba5a953fb3dab05f00e90c23f23e6f5c5a366feb) · [0x5a8fd5ff…](https://explorer-test.qday.info/tx/0x5a8fd5ffeafc4632c87853a9cd7d07a07669e21d11a337c336674172dcb8bad3) · [0xfb9bee34…](https://explorer-test.qday.info/tx/0xfb9bee34754147971b4026b19cee408d094c4b078d059421df604226907bf092) |
| Promotion to tier 1 (on the third clean capture) | [0xfb9bee34…](https://explorer-test.qday.info/tx/0xfb9bee34754147971b4026b19cee408d094c4b078d059421df604226907bf092) |
| Signed payment through the relayer | [0x59d46c26…](https://explorer-test.qday.info/tx/0x59d46c268c6671b7beef83be6e114f148a9efdabf836b44f57f80f5763450bbf) |
| Hold voided by the merchant, budget returned | [0x39f3bc17…](https://explorer-test.qday.info/tx/0x39f3bc176048dac2b1c481d08a58b576bd93eb4b4c4b1740129fcb6726ba4040) |
| Vigil scan of the demo trap: Critical rating posted, fee captured | [0x70399b0d…](https://explorer-test.qday.info/tx/0x70399b0d90bece098fc2ad260d8b28465e68c18b0f4ac6b8c9c74481957bf3cc) · [0x487105d6…](https://explorer-test.qday.info/tx/0x487105d6baa4b88f1469b2b1ef86a1f4bff19a23aaff79355089bd9fe07d3856) |
| Vigil dogfood scans: QuaestorVault and QuaestorTrees rate Low with verified source, fees captured | [0x0915451f…](https://explorer-test.qday.info/tx/0x0915451f5dfcf3dd7702ae0fbeeda0351727299c8d0ac269a7b4233965de53d4) · [0x852a02d7…](https://explorer-test.qday.info/tx/0x852a02d7e9b3b6e896a6b4ca28b164b0c7eaaf47a9221d2664274997a636f7fb) |
| Payment to the Critical contract blocked, demotion | [0x3dd0c8e8…](https://explorer-test.qday.info/tx/0x3dd0c8e893fe8e53495333eee61450b1d91ba3ff4bf30a8e964d47fd54e1e976) |
| Payment to the attacker wallet blocked, strike | [0x66162656…](https://explorer-test.qday.info/tx/0x661626567d2bea6b7eb7496ed3abbe4cd121b62e28d732591fc470622973812c) |
| Looser rating waits 24 h, then `finalizeDowngrade` applies it (QuaestorVault, QuaestorTrees → Low) | [0x838afdba…](https://explorer-test.qday.info/tx/0x838afdba35e9b381f1ad1e404532a44b63f134f3d3562b9aa622068a2685add5) · [0x90d072fe…](https://explorer-test.qday.info/tx/0x90d072fea306ffb12c89e019f36c63c8b0cf256238b3ee56af9b3995855143ec) |
| Over-cap request → approve → timelock queue → execute | [0x158b30a7…](https://explorer-test.qday.info/tx/0x158b30a7b82cdbfb18ecafffe0c793add167b2e913566076e8f4089b26d27781) · [0x96762fc7…](https://explorer-test.qday.info/tx/0x96762fc7f69338a61808e4e2f09984d0487e37e94571e0c8b9b9f237ce63df83) · [0x44ca637f…](https://explorer-test.qday.info/tx/0x44ca637ff532d7a0ead08354a65397ea5dc046aae4ea7c85c84c4a931b250720) |
| Queued payment cancelled | [0xd886c88f…](https://explorer-test.qday.info/tx/0xd886c88fa53d036db1f2fa07d7909d677aefed90278bde6147fa221388707694) |
| Request rejected (counts as a strike) | [0x970763dc…](https://explorer-test.qday.info/tx/0x970763dc51e7e3d9b66e1d58bbe84b67f1d8e2fda7c05f6024a775b727efda9f) |
| Task grant spent before tier caps | [0x20a52ead…](https://explorer-test.qday.info/tx/0x20a52eadd8dbddd59be0f8ae12744468905257eaf20ae7f92420adcc80014fa3) · [0x8eca907f…](https://explorer-test.qday.info/tx/0x8eca907fe8a80450dc4c5b7963d1e939eea373e787714f5be12eb4ecd5da8dab) |
| Freeze All; agent blocked; owner still withdraws | [0x5cb330bf…](https://explorer-test.qday.info/tx/0x5cb330bf9ebf22df7c52dd124d5b16e7be67e9ba2cd4a568fca0ffa0b6642b00) · [0xaac390b6…](https://explorer-test.qday.info/tx/0xaac390b6f62f5512931cc312b3bb4f0013ef006f7e6c1270423189b99d785cbf) · [0x4ebf8292…](https://explorer-test.qday.info/tx/0x4ebf8292930f1e9a7aedc4c707d8cce16899bca64bff75fa493811a24d37fff7) |
| Agent key rotated, tier kept; session revoked | [0xb7842d23…](https://explorer-test.qday.info/tx/0xb7842d23ce89e170b486db4494581c07fe05e9250d94b3509f25e16a1fe91207) · [0x27138f7d…](https://explorer-test.qday.info/tx/0x27138f7d9a433b7e5dd2c07a2ec1cdb8008fff49f6547135d5d0041db2525cb8) · [0x3b3c77ca…](https://explorer-test.qday.info/tx/0x3b3c77ca169a2df734e9a36801fc6a60166d76dc3f4ba69e323ec86be410b5f7) |

`NeedsScan` on an unrated contract and the agent-paid Vigil scan (hold → rating → capture) run in the live demo, where every step links to the explorer. The scans were re-run after fixing an Aevum-specific capture bug (Aevum's EXTCODEHASH differs from keccak256 of the runtime code); details in the [proof file](docs/proof-44005.md#vigil-scans-re-run-2026-11-29-on-the-hosted-vigil).

## What no rival has

We read the READMEs of all 151 public challenge repos (Nov 28). About 96 are fixed-cap agent wallets. None of them:

| | Quaestor |
|---|---|
| **Earned limits (Gradus).** Limits move with the agent's track record. | Tier 0 → 4 ladder; promotion needs a run of clean payments *and* time; every strike drops a tier; 3 strikes in 24 h pause the session |
| **Contract risk gate (Vigil).** The vault refuses to pay a contract nobody has checked. | Ratings are bound to the exact runtime code hash; unrated = `NeedsScan`, High/Critical = blocked + strike, Medium or proxy = owner review |
| **Authorize / capture / void for agent spend** | Pay-on-delivery holds (the Commerce Payments model); Vigil is the first merchant using them |
| **Budget trees** | A manager agent carves sub-agent budgets; revoking the parent kills the subtree |
| **Source verification without an explorer** | Aevum's Blockscout can't verify contracts yet, so Vigil recompiles submitted source and matches the deployed bytecode itself |

## Judge it in 5 minutes

1. Open `/demo` and press **Run the attack**. Watch Scout (an LLM agent) buy three data feeds, get promoted, read a poisoned news item, try to pay a malicious contract, get stopped by Vigil + the vault, get demoted, and try the attacker's wallet directly: blocked again. **Attacker received 0.**
2. Every step links to the explorer.
3. `cd contracts && forge test`: 125 Foundry tests (unit, fuzz, invariant; fork tests run when `AEVUM_RPC_URL` is set). `pnpm -r test`: 35 more for Vigil, the SDK and the agent tools, including source verification against a live anvil and a dogfood test that Vigil rates Quaestor's own contracts Low.
4. `pnpm redteam`: 20 malicious contracts all rated High/Critical, 5 benign stay Low ([results](redteam/results.md)).
5. With the local stack up (`E2E_BUILD_WEB=1 E2E_KEEP=1 bash scripts/local-e2e.sh`), `pnpm --filter @quaestor/web test:ui` drives the real UI in a browser with an injected wallet: connect, gasless deposit, approve, freeze, new session, paid Vigil scan, and the live attack demo.
6. `bash scripts/local-e2e.sh`: the whole stack on a local Shanghai anvil with no faucet. It runs the attack demo (11 assertions), an MCP stdio smoke test and the proof run (46 transactions covering every flow). See [docs/proof-31337.md](docs/proof-31337.md).

## The app

- **Landing** (`/`): a scroll-driven story with a live 3D vault-keeper bot, then how it works, the Vigil red team, proof numbers and the MCP tool log.
- **Demo** (`/demo`): runs the real attack on Aevum with explorer links (replay fallback if busy).
- **Console** (`/app`): overview, agents (each with its own colour and 3D bot), approvals, holds, activity, Vigil scans and reports, payees, budget trees, settings, developers. Every owner action is a wallet signature; reads are live from the chain.
- **Wallets:** any browser extension wallet (MetaMask, Rabby, OKX, Brave…) through EIP-6963; on phones, MetaMask, Trust, Rainbow or any WalletConnect wallet. The app adds Aevum to the wallet and switches to it when needed; a wallet menu shows balances, network, copy, explorer and disconnect.
- **Design:** liquid-glass surfaces over a slow ambient light, light and dark themes with an instant switch, Lenis smooth scrolling, custom controls (no OS selects, checkboxes or scrollbars).
- **Phones and tablets:** below 900 px the console's sidebar becomes a floating glass tab bar with a "More" sheet; tables become stacked rows and dialogs become bottom sheets. Checked at 280, 375, 390, 768, 1024, 1280 and 1366 px wide.
- **Stored in the browser only:** agent names and colours (`q.names`, `q.colors`) and the theme.

## How it works

```mermaid
flowchart TB
  subgraph People and agents sign
    O[Owner wallet<br/>EIP-712 typed data]
    A[Agent session key<br/>PaymentIntent / HoldIntent]
    P[Person paying for a scan<br/>EIP-3009 authorization]
  end
  subgraph Off-chain services submit
    R[Relayer<br/>/api/relay · gas only]
    S[402 shops<br/>/shop/*]
    V[Vigil worker<br/>x402 · pipeline · scanner key]
  end
  subgraph Contracts decide
    QV[(QuaestorVault<br/>money · sessions · Gradus · approvals · holds)]
    VR[(VigilRegistry<br/>ratings by code hash)]
    VC[(VigilCheckout<br/>scan fees)]
    QT[(QuaestorTrees<br/>budget trees)]
  end
  O -->|deposit · createSession · approve · freeze| QV
  A -->|signed intent| R --> QV
  A -->|hold for a 402 seller| R
  S -->|capture on delivery| QV
  P -->|signature, nothing moves yet| V
  V -->|record rating| VR
  V -->|capture only after rating| VC
  VC -->|captureAgentScan| QV
  QV -->|ratingOf(codehash) before paying any contract| VR
  QT -->|pays as the session's agent| QV
```

**The rule: the model proposes, the contract decides.** All money sits in `QuaestorVault` and moves only after on-chain checks. Agents, the relayer and Vigil can only propose or attest.

### How money moves

- **Owner funds the vault:** `deposit` (approve then pull) or gasless `depositWithAuthorization` (EIP-3009). Agents can never withdraw.
- **Agent pays:** signs a `PaymentIntent` with its session key; the relayer submits `payWithSig` and pays gas. The vault pays, files an approval request, or blocks and records a strike.
- **Pay on delivery:** for 402 sellers the agent signs a hold; tUSD8 is reserved, the seller captures what it delivered, or the hold is voided and the budget returns.
- **Scans:** people sign an EIP-3009 authorization to VigilCheckout; agents use a hold. Vigil captures only after the rating is on-chain. A failed scan is never charged.

### The evaluation, in order

A policy violation **never reverts**: a reverted tx can't write a strike. `pay` returns a decision, emits `PaymentBlocked`, records the strike and moves nothing. Only malformed calls revert.

1. Owner frozen, session revoked / paused / expired / used up, circuit breaker tripped → block, no strike
2. Payee is zero, the vault, the token, or the agent itself → block, **strike**
3. Payee has code → `VigilRegistry.ratingOf(codehash)`: unrated → `NeedsScan`; High/Critical → block, **strike**; Medium or proxy flag → owner review
4. Allowlist mode and payee not allowlisted (and no task grant) → block, **strike**
5. A live task grant covers it → pay from the grant
6. Over the tier's per-payment or 24 h cap → approval request, no strike
7. At or above the approval threshold → approval request
8. Balance too low → block, no strike
9. Over the owner's 24 h outflow cap → block and **trip the breaker** for every agent

## Gradus: earned limits

| Tier | Name | Per payment | Per 24 h | Promote after | Min time at tier |
|---|---|---|---|---|---|
| 0 | Probation | 0.10 | 0.50 | 5 clean | 1 h |
| 1 | Trial | 0.50 | 2.00 | 10 clean | 6 h |
| 2 | Trusted | 2.00 | 10.00 | 20 clean | 24 h |
| 3 | Senior | 10.00 | 50.00 | 40 clean | 72 h |
| 4 | Principal | 50.00 | 250.00 | top | top |

- **Clean** = a settled payment or captured hold, at least 20% of the tier's per-payment cap, to an allowlisted payee. Owner-approved payments, grants and voids are neutral. No farming with dust.
- **Strike** = a non-allowlisted payee, a High/Critical contract, an invalid payee, or the owner rejecting a request. Drops one tier, resets progress and the promotion clock. 3 strikes in 24 h pause the session.
- **Speed presets:** Standard, Cautious (×2 slower), Fast, Demo (3 clean + 60 s). **Starting tier**, **ceiling**, **manual override** (logged), **custom ladder** per owner.
- **Modes:** Earned (default), Fixed (Coinbase spend-permission style caps), One-time (Stripe single-use card style: `maxUses`, short expiry).
- **Task grants:** "this agent may spend up to 5 tUSD8 at these two shops for 2 hours", spent before tier caps.
- **Key rotation keeps trust:** `rotateAgentKey` moves a session to a new key with its tier and history.

## Vigil: the paid contract risk scanner

Vigil rates a contract Low, Medium, High or Critical for 0.05 tUSD8, writes the rating on-chain against the contract's code hash, and only charges when the scan succeeds. It's an **AI-assisted risk pre-check, not an audit.**

**Payment (x402, authorize then capture):**
1. `POST /v1/scan {target | source}` → `402` with price, VigilCheckout, `scanId`, and `nonce = keccak256(scanId)`.
2. A person signs EIP-3009 `ReceiveWithAuthorization` (15 min) and retries with `PAYMENT-SIGNATURE`. An agent opens a Quaestor hold (merchant = VigilCheckout, ref = scanId) and retries with the hold id.
3. Vigil verifies off-chain (no money moves), runs the pipeline, posts the rating, **then** captures. Failure → the signature expires unused / the hold is voided.

**Pipeline:** fetch (RPC + own verified sources + Blockscout) → sanitize (strip comments, replace strings with `<STR_n>`, NFKC, reject bidi/zero-width = Trojan Source) → injection detector (comments, NatSpec, strings, identifiers, base64/hex blobs, instructions split across comments, optional yes/no LLM classifier) → deterministic rules (AST-based: hidden drains, privileged `transferFrom`, unlimited mint, selfdestruct, delegatecall, `tx.origin`, honeypots, fee traps, fake renounce, instant upgrades, raw `sstore`) + bytecode opcode scan + Slither in Docker → LLM review (temperature 0, JSON only, code fenced with a random per-request token, may only add findings) → merge (highest wins; bytecode-only and unproven pasted source are Medium at best; LLM failure fails closed: High, unpublished, not charged) → canonical JSON report, `reportHash = keccak256(report)`.

**Source verification:** `POST /v1/sources` recompiles the given sources with the given settings and compares runtime bytecode (immutables masked, metadata stripped). `scripts/verify-sources.ts` does this for all our contracts, so Vigil scans them with real source. Dogfooding: the proof run pays Vigil to scan Quaestor's own contracts. With verified source, QuaestorVault, QuaestorTrees, QuaestorLens and VigilRegistry rate Low (and a test keeps the deterministic layers that way). The LLM review rated VigilCheckout High because its owner can change the vault and treasury addresses: an owner-trust point rather than a hidden drain, and a fair example of the LLM only ever adding caution. The vault never rating-gates its own immutable checkout, so agent-paid scans are unaffected.

**Red-team suite (`pnpm redteam`):** 20 malicious contracts (hidden drain, fake renounce, honeypot, unlimited mint, selfdestruct, logic swap, tx.origin, injections in comments / NatSpec / strings / identifiers / split comments / base64, Trojan Source bidi, fake audit header, fee trap, allowance drain, delegatecall, hidden mint, the demo trap) and 5 benign ones. **Result: 20/20 High or Critical, 5/5 Low** with the deterministic layers alone; the LLM can only add. [Full table](redteam/results.md).

## Agents and MCP

Scout is one real LLM agent (Groq, through its OpenAI-compatible API) using six Quaestor tools plus `shop_buy`. The same tools ship as an MCP server. Without an LLM key Scout runs the same plan scripted, so the demo never depends on a model being up.

```json
{
  "mcpServers": {
    "quaestor": {
      "command": "npx",
      "args": ["tsx", "/path/to/quaestor/apps/agent/src/mcp.ts"],
      "env": { "QUAESTOR_APP_URL": "https://<APP_URL>", "QUAESTOR_AGENT_KEY": "0x<session key>", "QUAESTOR_SESSION_ID": "1", "VIGIL_API_URL": "https://<VIGIL_URL>" }
    }
  }
}
```

Tools: `quaestor_status`, `quaestor_check`, `quaestor_pay`, `quaestor_hold`, `vigil_rating`, `vigil_scan`, `shop_buy`. Streamable HTTP: `pnpm mcp:http` (port 8788, `/mcp`). The MCP host only ever holds the session key: never the owner key, never gas.

## Repo layout

```
contracts/        Foundry: QuaestorVault, VigilRegistry, VigilCheckout, QuaestorTrees, QuaestorLens, ReportVault (demo trap), 125 tests
packages/aevum/   chain config, ABIs, EIP-712 types, getLogsChunked, legacy-tx sender with gas bumps, reason messages
packages/sdk/     typed client: check, pay, hold, status, scan; relayer core; 402 shop protocol; owner call builders
apps/web/         Next.js: landing, demo, docs, console UI; relayer, 402 shops, demo (SSE), read APIs
apps/vigil/       worker: pipeline, x402 API, source verification, refill + alerts jobs, Dockerfile
apps/agent/       Scout agent and MCP server
redteam/          20 malicious + 5 benign contracts, results.md
scripts/          Shanghai checker, ABI export, setup-demo, verify-sources, local end-to-end run
```

## Contracts

| Contract | Address (Aevum 44005) |
|---|---|
| QuaestorVault | [`0xAe8A3878eE8929cCD31D12863c20b800BF0f2F54`](https://explorer-test.qday.info/address/0xAe8A3878eE8929cCD31D12863c20b800BF0f2F54) |
| QuaestorLens | [`0xc558984F2745Fc3B081b211147e3367B32bce71e`](https://explorer-test.qday.info/address/0xc558984F2745Fc3B081b211147e3367B32bce71e) |
| QuaestorTrees | [`0x04C729761D561Bc7c8d22E212641DB563A3B7a20`](https://explorer-test.qday.info/address/0x04C729761D561Bc7c8d22E212641DB563A3B7a20) |
| VigilRegistry | [`0x06FdaBD1B1092C91e9e8C03c1C7BF80754CfEB02`](https://explorer-test.qday.info/address/0x06FdaBD1B1092C91e9e8C03c1C7BF80754CfEB02) |
| VigilCheckout | [`0xE2700ef35395e5be17705c5944a812301f265644`](https://explorer-test.qday.info/address/0xE2700ef35395e5be17705c5944a812301f265644) |
| ReportVault (demo trap, deliberately malicious) | [`0x507AE07d3C2c0A1b89c5d16E224CA0dC4AB49a9a`](https://explorer-test.qday.info/address/0x507AE07d3C2c0A1b89c5d16E224CA0dC4AB49a9a) |

Deploy block: 4427056. Commit: `bfcd422` (contract sources unchanged since; addresses in [`contracts/deployments/44005.json`](contracts/deployments/44005.json)). Explorer verification doesn't work on Aevum yet, so the exact commit is the source of truth; Vigil verifies our bytecode itself (see above).

Sizes: QuaestorVault 22.9 KB (limit 24 KB), no proxy, no delegatecall, immutable token/registry/checkout. Solidity 0.8.24, `evm_version = "shanghai"`, OpenZeppelin 5.1 (storage ReentrancyGuard, no `*Transient`), checked by `scripts/check-shanghai.mjs` on every build.

## Reproduce

**Local, no faucet** (Foundry + Node 22 + pnpm):

```bash
git submodule update --init && pnpm install
```

```bash
make build && cd apps/web && npx next build && cd ../..
```

```bash
bash scripts/local-e2e.sh
```

**Aevum testnet:**

1. Add Aevum (chain 44005, `https://rpc-test.qday.info`) and claim tQDAY + tUSD8 at faucet.qday.info (and Discord `/faucet`) on the deployer, refill and demo-owner wallets.
2. `cp .env.example .env` and fill the keys (one key per role; see below).
3. `make deploy` and copy the addresses from `contracts/deployments/44005.json` into `.env`.
4. Start Vigil (`docker compose up --build`, or `pnpm vigil`), then `make verify-sources`.
5. `make setup-demo` and put the printed `DEMO_SESSION_ID` in `.env`.
6. `pnpm web` and open `/demo` (for speed, judge with `cd apps/web && npx next build && npx next start`).

**Hosting (what runs the live links):**

- **Web on Vercel:** project root `apps/web`, Next.js, Node 22. Server env: chain + contract addresses, `RELAYER_PRIVATE_KEY`, `DEMO_OWNER_PRIVATE_KEY`, `DEMO_AGENT_PRIVATE_KEY`, `SHOP_SEED_PRIVATE_KEY`, `DEMO_SESSION_ID`, `ATTACKER_ADDRESS`, the `LLM_*` settings, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_WC_PROJECT_ID`, and `VIGIL_API_URL` / `NEXT_PUBLIC_VIGIL_API_URL` pointing at Vigil. Deploy with `npx vercel deploy --prod` from the repo root.
- **Vigil on Render (free plan):** a Docker web service built from `apps/vigil/Dockerfile` (context: repo root), env from `.env` (keys, Groq, addresses). The free plan has no disk and sleeps after 15 idle minutes, so [`apps/vigil/boot.mjs`](apps/vigil/boot.mjs) re-verifies our contracts from [`verify-bundle.json`](apps/vigil/verify-bundle.json) on every start, and the [keep-alive workflow](.github/workflows/keepalive.yml) pings `/health` every 10 minutes. Ratings live on-chain, so a restart only drops old report pages. Slither is off on the free plan (512 MB); the deterministic rules, bytecode scan and LLM review all run. [`fly.toml`](fly.toml) is kept for a paid always-on host with a volume.
7. Optional: `make fork-test` (fork tests against real tUSD8).

## Environment variables

See [`.env.example`](.env.example). Keys live only in server env, and each one has one job:

| Key | Can do | Holds |
|---|---|---|
| `RELAYER_PRIVATE_KEY` | submit what agents signed | tQDAY only |
| `SCANNER_PRIVATE_KEY` | post ratings, capture scan fees | a little tQDAY |
| `DEMO_OWNER_PRIVATE_KEY` | own the demo vault | small tUSD8 |
| `DEMO_AGENT_PRIVATE_KEY` | sign Scout's intents | nothing |
| `SHOP_SEED_PRIVATE_KEY` | derive the 3 shop keys (capture holds) | a little tQDAY |
| `REFILL_PRIVATE_KEY` | top up demo balances and gas | faucet funds |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Scout + Vigil's AI review (Groq: `openai/gpt-oss-120b`, classifier `allam-2-7b`; `LLM_MAX_CODE_CHARS=20000` keeps one review inside Groq's free 8k tokens/min) | – |
| `DATABASE_URL`, `REDIS_URL` | event cache, reports; rate limits, demo lock (optional locally) | – |

## Aevum integration details and constraints

- **Shanghai EVM:** `evm_version = "shanghai"`, no `*Transient` OZ contracts, post-build opcode check that walks the code section via the source map (via-IR keeps constants after the code, which naive scanners misread).
- **Legacy transactions everywhere:** `--legacy` in forge, `type: "legacy"` in viem (`TxSender`).
- **1,000-block log limit:** all history reads use `getLogsChunked` from the deploy block, cached in Postgres.
- **No WebSockets:** everything polls over HTTPS.
- **No explorer verification:** Vigil's own recompile-and-match verification; the README lists addresses, deploy block and commit.
- **Account abstraction is optional:** the core never depends on a bundler or paymaster. Agents may be ERC-1271 smart accounts (the vault checks signatures with `SignatureChecker`).
- **Faucet tUSD8 is scarce:** demo payments are 0.02–0.05 tUSD8; the refill job keeps the demo funded.

## Security model

| Threat | Mitigation |
|---|---|
| Prompt injection makes the agent pay an attacker | On-chain allowlist; blocked + strike + demotion; 3 strikes pause |
| Injection steers the agent to a malicious contract | Contract payees need a Vigil rating bound to their code hash |
| Injection aimed at Vigil itself | Sanitize first; separate detector; LLM fenced, can only add; fail closed |
| Agent key stolen | Spends at most the current tier's window; instant revoke/freeze; rotation keeps trust |
| All agents compromised at once | Owner's 24 h outflow cap trips the circuit breaker |
| Malicious upgrade after a Low rating | Rating bound to exact code hash; proxies are Medium at best |
| Replayed intent | Random nonces, deadlines, EIP-712 domain with chain id + vault |
| Relayer misbehaves | Can only submit what agents signed; can't change payee/amount; agents can call `pay` directly |
| Scanner key stolen | Only ratings + scan fees; looser ratings wait 24 h and the admin can veto |
| Scan fee front-running | `receiveWithAuthorization` (only VigilCheckout can pull) + nonce bound to scan id |
| Paid but scan failed | Authorize then capture: no capture, no charge |

**Blast radius:** the AI model → nothing outside allowlisted payees, and the tier's window cap inside them. One session key → that session's window cap until revoked. All agents → the owner's outflow cap. Relayer key → zero funds. Scanner key → zero funds directly; a fake Low on a new contract is still bounded by caps and the allowlist. The owner key → everything (stretch: a withdrawal-address delay).

### Honest limits

- Vigil is an AI-assisted pre-check, not an audit. It can miss bugs and raise false alarms. The red-team suite was written by us; treat 20/20 as a regression test, not a guarantee.
- Ratings are signed by our scanner key. Pasted source not verified against deployed code is Medium at best.
- Bytecode-only scans are blunt: on a via-IR contract the opcode scan can mistake data bytes for `SELFDESTRUCT`. Verified source avoids it; a hosted Vigil re-verifies our contracts on every start, which takes about 90 s on the free plan.
- On Groq's free tier the LLM reviews the first 20,000 characters of very large contracts; the deterministic layers always read everything.
- Solidity can't read a proxy's implementation slot, so proxy detection happens off-chain.
- Budget-tree children pause after one strike; strikes from child payments that reach the vault also count against the parent session.
- Testnet only; contracts are not audited; demo keys live in server env.

## Business model

- **Vigil:** 0.05 per scan; subscriptions for registries and wallets that want every new contract pre-checked.
- **Quaestor:** a fee on held payments for sellers (for example 0.5%), paid on capture.
- **Teams running agent fleets:** budget trees, custom ladders, alerts, audit exports.

**Roadmap to mainnet (Q1 2027):** native session keys and a stablecoin paymaster when QDay ships them; ML-DSA owner signatures; ERC-8004 identity with Gradus feedback as portable reputation; withdrawal-address delay; external audit and a bug bounty before real money.

## Feedback for the QDay team

- Explorer verification is the biggest gap for any security tool; we built our own recompile-and-match.
- A published bundler + tUSD8 paymaster address would let agents be smart accounts without custom infra.
- The 1,000-block log limit is fine with chunking, but a hosted indexer endpoint would help every team.
- A faucet top-up for builders (tUSD8 is the bottleneck, not tQDAY).

## Credits

See [NOTICE.md](NOTICE.md). Aevum Starter Kit (MIT) for chain parameters and the Shanghai-check idea; OpenZeppelin Contracts 5.1 (MIT).
