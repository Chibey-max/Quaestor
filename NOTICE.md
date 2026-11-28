# Notices

Quaestor is MIT licensed (see `LICENSE`). It was built fresh for Aevum Builder Challenge #1 between Nov 16 and
Dec 11, 2026. It carries over ideas (caps, allowlist, guardian, timelock) from the author's earlier GuardRail project
but none of its code.

## Reused with credit

| What | Source | Author | License | Where |
|---|---|---|---|---|
| Aevum chain parameters, tUSD8 details, legacy-tx and Shanghai guidance | Aevum Starter Kit | QDay / PQA Labs | MIT | `packages/aevum/src/chain.ts` |
| Idea of a post-build Shanghai opcode check (`check-shanghai.mjs`) | Aevum Starter Kit | QDay / PQA Labs | MIT | `scripts/check-shanghai.mjs` (rewritten: walks instructions with the source map) |
| EIP712, ECDSA, SignatureChecker, SafeERC20, ReentrancyGuard (storage), Ownable2Step, ERC20 | OpenZeppelin Contracts 5.1.0 | OpenZeppelin | MIT | `contracts/node_modules/@openzeppelin/contracts` |
| forge-std | Foundry | Foundry contributors | MIT / Apache-2.0 | `contracts/lib/forge-std` |
| EIP-3009 `ReceiveWithAuthorization` semantics mirrored in the test mock | Circle FiatToken v2 (USDC) | Circle | Apache-2.0 (interface only; no code copied) | `contracts/src/mocks/MockTUSD8.sol` |

## Dependencies

| Package | Version | License |
|---|---|---|
| viem | 2.31.7 | MIT |
| @modelcontextprotocol/sdk | 1.17.5 | MIT |
| zod | 3.25.76 | MIT |
| hono, @hono/node-server | 4.9.8, 1.19.9 | MIT |
| @solidity-parser/parser | 0.20.2 | MIT |
| solc (solc-js) | 0.8.24 | MIT |
| pg | 8.16.3 | MIT |
| ioredis | 5.6.1 | MIT |
| next, react, react-dom | 15.5.29, 19.1.10 | MIT |
| wagmi, @rainbow-me/rainbowkit, @tanstack/react-query | 2.16.9, 2.2.8, 5.83.0 | MIT |
| tsx, typescript, vitest | 4.20.3, 5.9.3, 3.2.7 | MIT, Apache-2.0, MIT |
| Slither (Docker image only) | 0.11.3 | AGPL-3.0 (run as a separate tool, not linked) |

Exact versions are pinned in each `package.json` and the lockfile.
