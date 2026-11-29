/**
 * Submit the exact compiler input of every deployed contract to Vigil's /v1/sources, which recompiles and matches
 * the deployed bytecode. After this, Vigil scans those addresses with real source (Aevum's explorer can't verify
 * yet). It also dogfoods Vigil on Quaestor's own contracts. Run `forge build` first.
 *   ENV_FILE=.env pnpm tsx scripts/verify-sources.ts [contracts/deployments/44005.json]
 *   VERIFY_BUNDLE=apps/vigil/verify-bundle.json pnpm tsx scripts/verify-sources.ts   (write the requests, send nothing)
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const envFile = process.env.ENV_FILE ?? ".env";
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#\n]*?)\s*(#.*)?$/);
    if (m && m[2] !== undefined && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2];
  }
}
const vigil = process.env.VIGIL_API_URL ?? "http://localhost:8787";
const chainId = process.env.CHAIN_ID ?? "44005";
const depFile = process.argv[2] ?? `contracts/deployments/${chainId}.json`;
const dep = JSON.parse(readFileSync(depFile, "utf8")) as Record<string, string>;

const targets: [key: string, file: string, name: string][] = [
  ["vault", "QuaestorVault.sol", "QuaestorVault"],
  ["lens", "QuaestorLens.sol", "QuaestorLens"],
  ["trees", "QuaestorTrees.sol", "QuaestorTrees"],
  ["vigilRegistry", "VigilRegistry.sol", "VigilRegistry"],
  ["vigilCheckout", "VigilCheckout.sol", "VigilCheckout"],
  ["reportVault", "ReportVault.sol", "ReportVault"],
];

type Meta = {
  compiler: { version: string };
  sources: Record<string, unknown>;
  settings: { optimizer: { enabled: boolean; runs: number }; viaIR?: boolean; evmVersion?: string; remappings?: string[] };
};

const bundleFile = process.env.VERIFY_BUNDLE;
const bundle: unknown[] = [];
let failed = 0;
for (const [key, file, name] of targets) {
  const address = dep[key];
  if (!address) continue;
  const artifact = join("contracts/out", file, `${name}.json`);
  if (!existsSync(artifact)) {
    console.log(`- ${name}: no artifact (run forge build)`);
    continue;
  }
  // The artifact's metadata lists the exact files and settings solc used.
  const meta = (JSON.parse(readFileSync(artifact, "utf8")) as { metadata: Meta }).metadata;
  const s = meta.settings;
  const sources = Object.fromEntries(Object.keys(meta.sources).map((p) => [p, readFileSync(join("contracts", p), "utf8")]));
  const body = {
      address,
      sources,
      contractName: name,
      compilerVersion: meta.compiler.version.split("+")[0],
      optimizer: s.optimizer,
      viaIR: s.viaIR ?? false,
      evmVersion: s.evmVersion ?? "shanghai",
      remappings: s.remappings ?? [],
  };
  // Bundle mode: a hosted Vigil without a disk replays these requests against itself on every start.
  if (bundleFile) {
    bundle.push({ name, body });
    console.log(`+ ${name} added to the bundle`);
    continue;
  }
  const res = await fetch(`${vigil}/v1/sources`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json()) as { ok?: boolean; message?: string; codehash?: string };
  console.log(`${j.ok ? "✓" : "✗"} ${name} ${address} ${j.ok ? `verified (${j.codehash?.slice(0, 10)}…)` : j.message}`);
  if (!j.ok) failed++;
}
if (bundleFile) writeFileSync(bundleFile, JSON.stringify(bundle));
process.exit(failed ? 1 : 0);
