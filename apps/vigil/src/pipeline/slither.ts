import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Finding, Severity } from "./types.ts";

const IMPACT: Record<string, Severity> = { High: "High", Medium: "Medium", Low: "Low", Informational: "Low", Optimization: "Low" };

/**
 * Run Slither on pasted or verified source when it compiles. Runs in the worker container with a strict
 * timeout; the Docker image has no outbound network for the analysis step (solc versions are preinstalled).
 * Missing Slither or a compile failure is not an error: the deterministic rules still apply.
 */
export async function runSlither(source: string, timeoutMs = 60_000): Promise<{ ran: boolean; findings: Finding[]; error?: string }> {
  if (process.env.SLITHER_ENABLED !== "true") return { ran: false, findings: [] };
  const dir = await mkdtemp(join(tmpdir(), "vigil-"));
  const file = join(dir, "Target.sol");
  await writeFile(file, source);
  try {
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawn("slither", [file, "--json", "-", "--disable-color", "--exclude-informational", "--exclude-optimization"], {
        cwd: dir,
        env: { ...process.env, HTTP_PROXY: "http://0.0.0.0:0", HTTPS_PROXY: "http://0.0.0.0:0" },
      });
      let stdout = "";
      let stderr = "";
      const t = setTimeout(() => {
        p.kill("SIGKILL");
        reject(new Error("slither timeout"));
      }, timeoutMs);
      p.stdout.on("data", (d) => (stdout += d));
      p.stderr.on("data", (d) => (stderr += d));
      p.on("error", (e) => {
        clearTimeout(t);
        reject(e);
      });
      p.on("close", () => {
        clearTimeout(t);
        stdout.trim() ? resolve(stdout) : reject(new Error(stderr.slice(0, 300) || "no output"));
      });
    });
    const j = JSON.parse(out) as { success?: boolean; results?: { detectors?: { check: string; impact: string; description: string; first_markdown_element?: string }[] } };
    const dets = j.results?.detectors ?? [];
    return {
      ran: true,
      findings: dets.slice(0, 30).map((d, i) => ({
        id: `S${i + 1}-${d.check}`,
        title: `Slither: ${d.check}`,
        severity: IMPACT[d.impact] ?? "Low",
        source: "slither" as const,
        location: d.first_markdown_element,
        explanation: d.description.trim().slice(0, 600),
      })),
    };
  } catch (e) {
    return { ran: false, findings: [], error: String((e as Error).message ?? e) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
