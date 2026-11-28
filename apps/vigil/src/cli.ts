/**
 * Local, free analysis (no payment, no on-chain write):
 *   pnpm scan path/to/Contract.sol
 *   pnpm scan 0xContractAddress          (needs AEVUM_RPC_URL)
 */
import { readFileSync } from "node:fs";
import { isAddress } from "viem";
import { publicClientFor } from "@quaestor/aevum";
import { runPipeline } from "./pipeline/index.ts";
import { llmConfigFromEnv, config } from "./config.ts";

const arg = process.argv[2];
if (!arg) {
  console.error("usage: pnpm scan <file.sol | 0xaddress>");
  process.exit(2);
}
const input = isAddress(arg) ? { target: arg as `0x${string}` } : { source: readFileSync(arg, "utf8") };
const client = publicClientFor({ chainId: config.chainId, rpcUrl: process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info" });
const r = await runPipeline(input, { client, blockscoutApi: config.blockscoutApi, llm: llmConfigFromEnv(), chainId: config.chainId, onStage: (s) => process.stderr.write(`· ${s}\n`) });
console.log(JSON.stringify({ ok: r.ok, reportHash: r.reportHash, ...r.report }, null, 2));
