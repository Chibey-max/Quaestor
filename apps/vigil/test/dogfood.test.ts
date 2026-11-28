import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { runPipeline } from "../src/pipeline/index.ts";

/** Vigil on Quaestor's own contracts (all files solc used, from the forge artifact metadata) must not false-alarm. */
const root = join(__dirname, "../../../contracts");
const targets = [
  ["QuaestorVault.sol", "QuaestorVault"],
  ["QuaestorLens.sol", "QuaestorLens"],
  ["QuaestorTrees.sol", "QuaestorTrees"],
  ["VigilRegistry.sol", "VigilRegistry"],
  ["VigilCheckout.sol", "VigilCheckout"],
] as const;

describe.skipIf(!existsSync(join(root, "out")))("dogfood: Vigil on Quaestor", () => {
  for (const [file, name] of targets) {
    it(`${name} rates Low`, async () => {
      const meta = JSON.parse(readFileSync(join(root, "out", file, `${name}.json`), "utf8")).metadata as { sources: Record<string, unknown> };
      const source = Object.keys(meta.sources)
        .map((p) => `// ---- ${p}\n${readFileSync(join(root, p), "utf8")}`)
        .join("\n\n");
      const r = await runPipeline({ source }, { llm: null, chainId: 44005 });
      const loud = r.report.findings.filter((f) => f.severity !== "Low");
      expect(loud, JSON.stringify(loud, null, 2)).toEqual([]);
      expect(r.report.injectionAttempts).toEqual([]);
    });
  }
});
