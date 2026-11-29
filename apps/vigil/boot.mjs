// Starts Vigil, waits until it is healthy, then re-verifies Quaestor's contracts from the bundled sources
// (verify-bundle.json, written by `VERIFY_BUNDLE=apps/vigil/verify-bundle.json pnpm tsx scripts/verify-sources.ts`).
// Free hosts have no disk, so this runs on every start; the ratings themselves live on-chain.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const port = process.env.VIGIL_PORT ?? process.env.PORT ?? "8787";
const base = `http://127.0.0.1:${port}`;
const vigil = spawn("npx", ["tsx", "src/main.ts"], { stdio: "inherit", cwd: new URL(".", import.meta.url).pathname });
vigil.on("exit", (code) => process.exit(code ?? 1));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => vigil.kill(sig));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  if (process.env.VIGIL_BOOT_VERIFY === "false") return;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    await sleep(1000);
  }
  // Small contracts first (the demo trap leads); VIGIL_BOOT_SKIP lists contracts too heavy to compile on a
  // small instance (QuaestorTrees ran Render's free 512 MB instance out of memory).
  const skip = new Set((process.env.VIGIL_BOOT_SKIP ?? "").split(",").map((x) => x.trim()).filter(Boolean));
  const order = ["ReportVault", "QuaestorLens", "VigilCheckout", "VigilRegistry", "QuaestorVault", "QuaestorTrees"];
  const bundle = JSON.parse(readFileSync(new URL("./verify-bundle.json", import.meta.url), "utf8"))
    .filter((b) => !skip.has(b.name))
    .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  for (const { name, body } of bundle) {
    try {
      const r = await fetch(`${base}/v1/sources`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      console.log(`boot verify ${j.ok ? "✓" : "✗"} ${name} ${j.ok ? "" : j.message ?? ""}`);
    } catch (e) {
      console.log(`boot verify ✗ ${name} ${e.message}`);
    }
  }
}
main();
