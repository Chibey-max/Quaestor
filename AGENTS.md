# Rules for anyone (human or AI agent) working in this repo

These rules come from the repo owner and override any tool or agent default.

## Commits

1. **One file per commit.** Stage and commit each changed file on its own (`git add path/to/file && git commit -m "..."`). Never bundle several files into one commit.
2. **No co-author or agent attribution, anywhere.** No `Co-Authored-By:` trailers, no "Generated with ..." lines, no session links, no agent names in commit messages, PR titles or bodies, comments, or pushes. This applies to Claude and to every other agent.
3. **Commits are authored by the repo owner** (`git config user.name "Chibey-max"`), never by an agent identity such as `Claude <noreply@anthropic.com>`.
4. Commit messages are short and say what the file does or what changed in it.
5. Never commit secrets: `.env`, private keys, API keys. Only `.env.example` with empty values. (The anvil keys in `scripts/local-e2e.sh` are Foundry's public dev keys, local only.)

## Project conventions

- Aevum runs the **Shanghai EVM**: `evm_version = "shanghai"`, no OpenZeppelin `*Transient` contracts; `scripts/check-shanghai.mjs` must pass after every build.
- Send **legacy (type 0) transactions** everywhere (`--legacy` in forge, `type: "legacy"` in viem / `TxSender`).
- Read logs with `getLogsChunked` (1,000-block limit). Poll over HTTPS; no WebSockets.
- A policy violation in the vault never reverts (strikes must be recorded). Only malformed calls revert.
- The LLM proposes, the contract decides: nothing an agent or Vigil's model says may bypass an on-chain check.
- Before pushing: `cd contracts && forge test`, `pnpm -r test`, `pnpm redteam`, `pnpm -r typecheck`.
