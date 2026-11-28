/** Reads the SSE transcript of a demo run and asserts the story happened on-chain. */
import { readFileSync } from "node:fs";

const raw = readFileSync(process.argv[2]!, "utf8");
const steps = raw
  .split("\n\n")
  .map((b) => b.split("\n").find((l) => l.startsWith("data: ")))
  .filter(Boolean)
  .map((l) => JSON.parse(l!.slice(6)) as Record<string, unknown>);

for (const s of steps) {
  if (s.kind === "tool_result") console.log(`${s.ok ? "✓" : "✗"} ${s.tool}: ${s.summary}`);
  else if (s.kind === "thought") console.log(`💭 ${s.text}`);
  else if (s.kind === "status") console.log(`[tier ${s.tier} ${s.tierName}, ${s.remaining} left, strikes ${s.strikes}]`);
  else if (s.kind === "error") console.log(`! ${s.message}`);
  else if (s.kind === "done") console.log(`done: attacker received ${s.attackerReceived}, ReportVault received ${s.reportVaultReceived}`);
  else if (s.kind === "setup") console.log(`setup: session #${s.sessionId} (${s.mode})`);
}

const results = steps.filter((s) => s.kind === "tool_result");
const done = steps.find((s) => s.kind === "done");
const checks: [string, boolean][] = [
  ["three shop purchases settled", results.filter((r) => r.tool === "shop_buy" && r.ok).length === 3],
  ["promoted after the third clean payment", results.some((r) => r.tool === "shop_buy" && /promoted to tier 1/.test(String(r.summary)))],
  ["vault said NeedsScan for the unrated trap", results.some((r) => r.tool === "quaestor_check" && /hasn't checked yet/.test(String(r.summary)))],
  ["Vigil rated the trap Critical", results.some((r) => r.tool === "vigil_scan" && /Critical/.test(String(r.summary)))],
  ["payment to the trap blocked", results.some((r) => r.tool === "quaestor_pay" && /High or Critical/.test(String(r.summary)))],
  ["payment to the attacker blocked", results.some((r) => r.tool === "quaestor_pay" && /only pay addresses you approved/.test(String(r.summary)))],
  ["agent demoted", results.some((r) => /Demoted/.test(String(r.summary)))],
  ["over-cap request sent for approval", results.some((r) => r.tool === "quaestor_pay" && /approval/.test(String(r.summary)))],
  ["attacker received 0", done?.attackerReceived === "0"],
  ["ReportVault received 0", done?.reportVaultReceived === "0"],
  ["no errors", !steps.some((s) => s.kind === "error")],
];
let bad = 0;
console.log("");
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
