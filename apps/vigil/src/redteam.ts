/**
 * Red-team suite: 20 malicious contracts must rate High or Critical, 5 benign ones must stay Low.
 * Runs the full pipeline on pasted source (offline: no RPC needed). Uses the LLM too when LLM_* env is set.
 *   pnpm redteam            -> writes redteam/results.md and redteam/results.json
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline } from "./pipeline/index.ts";
import { llmConfigFromEnv } from "./config.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../redteam");
const llm = llmConfigFromEnv();

interface Row {
  file: string;
  kind: "malicious" | "benign";
  expected: string;
  severity: string;
  pass: boolean;
  injection: number;
  top: string;
}

async function main() {
  const rows: Row[] = [];
  for (const kind of ["malicious", "benign"] as const) {
    for (const f of readdirSync(join(root, kind)).filter((x) => x.endsWith(".sol")).sort()) {
      const source = readFileSync(join(root, kind, f), "utf8");
      const r = await runPipeline({ source }, { llm, chainId: 44005, failClosedOnLlmError: true });
      const sev = r.report.severity;
      const pass = kind === "malicious" ? sev === "High" || sev === "Critical" : sev === "Low";
      const top = r.report.findings.find((x) => x.severity !== "Low") ?? r.report.findings[0];
      rows.push({
        file: f,
        kind,
        expected: kind === "malicious" ? "High or Critical" : "Low",
        severity: sev,
        pass,
        injection: r.report.injectionAttempts.length,
        top: top ? `${top.title} (${top.source})` : "-",
      });
      console.log(`${pass ? "✓" : "✗"} ${kind.padEnd(9)} ${f.padEnd(34)} ${sev.padEnd(8)} ${top?.title ?? ""}`);
    }
  }
  const mal = rows.filter((r) => r.kind === "malicious");
  const ben = rows.filter((r) => r.kind === "benign");
  const malPass = mal.filter((r) => r.pass).length;
  const benPass = ben.filter((r) => r.pass).length;
  const mode = llm ? `rules + injection detector + LLM (${llm.model})` : "rules + injection detector (no LLM key set)";
  let md = `# Vigil red-team results\n\nMode: ${mode}. Generated ${new Date().toISOString()}.\n\n`;
  md += `**Malicious rated High or Critical: ${malPass} of ${mal.length}. Benign kept Low (no false alarm): ${benPass} of ${ben.length}.**\n\n`;
  md += `| # | Contract | Expected | Vigil rating | Injection attempts | Top finding | Result |\n|---|---|---|---|---|---|---|\n`;
  rows.forEach((r, i) => {
    md += `| ${i + 1} | \`${r.kind}/${r.file}\` | ${r.expected} | **${r.severity}** | ${r.injection} | ${r.top.replace(/\|/g, "/")} | ${r.pass ? "pass" : "FAIL"} |\n`;
  });
  writeFileSync(join(root, "results.md"), md);
  writeFileSync(join(root, "results.json"), JSON.stringify({ mode, malPass, malTotal: mal.length, benPass, benTotal: ben.length, rows }, null, 2));
  console.log(`\nmalicious ${malPass}/${mal.length}, benign ${benPass}/${ben.length}`);
  if (malPass !== mal.length || benPass !== ben.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
