/**
 * Re-run the proof run's person-paid Vigil scans for chosen contracts and append them to docs/proof-<chainId>.md.
 * Used when the hosted Vigil was down during the main run.
 *   VIGIL_API_URL=https://… pnpm tsx scripts/proof-scans.ts reportVault vault trees
 */
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deploymentFromEnv, explorerTx } from "@quaestor/aevum";
import { VigilClient } from "@quaestor/sdk";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#\n]*?)\s*(#.*)?$/);
    if (m && m[2] !== undefined && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2];
  }
}
const d = deploymentFromEnv();
const owner = privateKeyToAccount(process.env.DEMO_OWNER_PRIVATE_KEY as Hex);
const vigil = new VigilClient(process.env.VIGIL_API_URL ?? "http://localhost:8787");
const LABEL: Record<string, string> = { reportVault: "ReportVault (demo trap)", vault: "QuaestorVault (dogfood)", trees: "QuaestorTrees (dogfood)", lens: "QuaestorLens (dogfood)", vigilRegistry: "VigilRegistry (dogfood)", vigilCheckout: "VigilCheckout (dogfood)" };
const out = `docs/proof-${d.chainId}.md`;
const rows: string[] = [];
for (const key of process.argv.slice(2)) {
  const target = (d as unknown as Record<string, Address | undefined>)[key];
  if (!target) continue;
  const r = await vigil.scanAsPerson(owner, d, { target });
  const b = r.body as { ok?: boolean; message?: string; report?: { severity: string; txRating?: string; txCapture?: string } };
  if (!b.ok) {
    console.log(`✗ ${LABEL[key]}: ${b.message}`);
    continue;
  }
  const add = (flow: string, res: string, tx?: string) => {
    if (!tx) return;
    rows.push(`| + | ${flow} | ${res} | [${tx.slice(0, 10)}…](${explorerTx(d, tx as Hex)}) |`);
    console.log(`✓ ${flow}: ${res} ${tx}`);
  };
  add(`Vigil rating posted: ${LABEL[key]}`, b.report!.severity, b.report!.txRating);
  add(`Vigil scan fee captured: ${LABEL[key]}`, "0.05 tUSD8", b.report!.txCapture);
}
if (rows.length) appendFileSync(out, `\n\n**Scans re-run on ${new Date().toISOString().slice(0, 10)} against the hosted Vigil** (it was down mid-run the first time):\n\n| # | Flow | Result | Tx |\n|---|---|---|---|\n${rows.join("\n")}\n`);
