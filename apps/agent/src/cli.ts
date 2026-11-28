/**
 * Run Scout in the terminal against a deployment:
 *   pnpm scout            honest mode
 *   pnpm scout --attack   red-team mode (Scout obeys injected text; the vault still stops it)
 */
import type { Address } from "viem";
import { agentFromEnv } from "./context.ts";
import { llmFromEnv } from "./llm.ts";
import { runScout } from "./scout.ts";

const { agent, vigil, reader, d, shopBaseUrl } = await agentFromEnv();
await runScout({
  agent,
  reader,
  vigil,
  shopBaseUrl,
  llm: process.argv.includes("--scripted") ? null : llmFromEnv(),
  redTeam: process.argv.includes("--attack"),
  includeApproval: process.argv.includes("--approval"),
  reportVault: d.reportVault,
  attacker: process.env.ATTACKER_ADDRESS as Address | undefined,
  onStep: (s) => {
    if (s.kind === "tool_result") console.log(`  ${s.ok ? "✓" : "✗"} ${s.tool}: ${s.summary}${s.txs.map((t) => `\n      ${t.label}: ${t.url}`).join("")}`);
    else if (s.kind === "tool_call") console.log(`→ ${s.tool}(${JSON.stringify(s.args)})`);
    else if (s.kind === "thought") console.log(`💭 ${s.text}`);
    else if (s.kind === "status") console.log(`[tier ${s.tier} ${s.tierName}, ${s.remaining} left, strikes ${s.strikes}${s.active ? "" : ", INACTIVE"}]`);
    else if (s.kind === "done") console.log(`\nDone (${s.mode}${s.redTeam ? ", red-team" : ""}). Attacker received ${s.attackerReceived} tUSD8; ReportVault received ${s.reportVaultReceived} tUSD8.`);
    else console.log(`! ${s.message}`);
  },
});
