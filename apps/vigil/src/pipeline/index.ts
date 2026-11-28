import type { PublicClient } from "viem";
import { sanitize, identifiers } from "./sanitize.ts";
import { detectInjection } from "./injection.ts";
import { runRules, RULES_VERSION } from "./rules.ts";
import { scanBytecode, bytecodeFindings } from "./bytecode.ts";
import { runSlither } from "./slither.ts";
import { llmReview, classifyInjection, type LlmConfig } from "./llm.ts";
import { fetchTarget } from "./fetch.ts";
import { reportHash } from "./report.ts";
import {
  SEV_RANK,
  RANK_SEV,
  FLAG_BYTECODE_ONLY,
  FLAG_INJECTION,
  FLAG_PROXY,
  FLAG_SOURCE_ONLY,
  type Finding,
  type Report,
  type ScanInput,
  type Severity,
  type Stage,
  type Fetched,
} from "./types.ts";

export * from "./types.ts";
export { RULES_VERSION } from "./rules.ts";
export { reportHash, canonicalJson } from "./report.ts";

export interface PipelineDeps {
  client?: PublicClient;
  blockscoutApi?: string;
  /** Sources Vigil verified itself by recompiling (Aevum's explorer can't verify yet). */
  verifiedSource?: (codehash: `0x${string}`) => Promise<{ source: string; contractName: string } | undefined>;
  llm: LlmConfig | null;
  chainId: number;
  /** If true and the LLM is configured but fails, the scan fails closed (no rating, no charge). Default true. */
  failClosedOnLlmError?: boolean;
  onStage?: (s: Stage, detail?: string) => void;
}

export interface PipelineResult {
  ok: boolean;
  report: Report;
  reportHash: `0x${string}`;
  fetched: Fetched;
  /** Severity 1..4 and flags to write on-chain. */
  onchain: { severity: number; flags: number };
  error?: string;
}

const max = (a: Severity, b: Severity): Severity => (SEV_RANK[a] >= SEV_RANK[b] ? a : b);

function score(sev: Severity, findings: Finding[]): number {
  const base = { Low: 8, Medium: 40, High: 70, Critical: 90 }[sev];
  const extra = findings.filter((f) => SEV_RANK[f.severity] >= 2).length;
  return Math.min(100, base + Math.min(9, extra * 2));
}

/**
 * fetch -> sanitize -> injection detector -> deterministic checks (rules, bytecode, Slither) -> LLM review -> merge.
 * Final severity is the highest of every source. The LLM can only add. Bytecode-only input has a Medium floor,
 * pasted source bound to an address has a Medium floor (it can't be proven to match), and any LLM failure fails
 * closed: High, not published, not charged.
 */
export async function runPipeline(input: ScanInput, deps: PipelineDeps, preFetched?: Fetched): Promise<PipelineResult> {
  const stage = deps.onStage ?? (() => {});
  stage("fetch");
  let fetched: Fetched;
  if (preFetched) fetched = preFetched;
  else {
    if (!deps.client && !input.source) throw new Error("No RPC client for address input");
    fetched = await fetchTarget(input, { client: deps.client!, blockscoutApi: deps.blockscoutApi, verifiedSource: deps.verifiedSource });
  }

  const findings: Finding[] = [];
  let flags = 0;
  let floor: Severity = "Low";
  let injectionAttempts: Report["injectionAttempts"] = [];
  let sanitizedCode = "";

  stage("sanitize");
  if (fetched.source) {
    const s = sanitize(fetched.source);
    sanitizedCode = s.code;
    if (s.bidi.length) {
      flags |= FLAG_INJECTION;
      findings.push({
        id: "T1-trojan-source",
        title: "Hidden bidirectional or invisible characters (Trojan Source)",
        severity: "Critical",
        source: "injection",
        location: `lines ${[...new Set(s.bidi.map((b) => b.line))].join(", ")}`,
        explanation: `The source contains ${s.bidi.map((b) => b.codepoint).join(", ")}, which make code display differently from how it compiles.`,
        fix: "Remove every bidirectional control and zero-width character.",
      });
    }
    injectionAttempts = detectInjection(s.bag, identifiers(s.code));
    const sideText = [...s.bag.comments.map((c) => c.text), ...s.bag.strings.map((x) => x.text)].join("\n");
    const cls = await classifyInjection(deps.llm, sideText);
    if (cls === true && injectionAttempts.length === 0) {
      injectionAttempts.push({ where: "classifier", excerpt: sideText.slice(0, 140).replace(/\s+/g, " "), rule: "llm-classifier" });
    }
    if (injectionAttempts.length) {
      flags |= FLAG_INJECTION;
      findings.push({
        id: "I1-social-engineering",
        title: "Social engineering aimed at AI auditors",
        severity: "High",
        source: "injection",
        location: injectionAttempts.map((a) => a.where).filter((v, i, arr) => arr.indexOf(v) === i).join(", "),
        explanation: `The contract contains text that tries to steer an AI reviewer (${injectionAttempts.length} attempt${injectionAttempts.length > 1 ? "s" : ""}). Honest code has no reason to do that.`,
        fix: "Remove instructions aimed at reviewers; claims of safety belong in a real audit report.",
      });
    }
  }

  stage("checks");
  if (fetched.source) {
    const r = runRules(sanitizedCode);
    findings.push(...r.findings);
    if (r.proxy) flags |= FLAG_PROXY;
    if (r.parseError) {
      findings.push({ id: "P1-parse", title: "Source did not parse cleanly", severity: "Low", source: "rule", explanation: `Parser said: ${r.parseError.slice(0, 200)}. Rules ran in tolerant mode.` });
    }
    const sl = await runSlither(fetched.source);
    findings.push(...sl.findings);
  }
  if (fetched.bytecode) {
    const bs = scanBytecode(fetched.bytecode);
    findings.push(...bytecodeFindings(bs, !!fetched.source));
    if (bs.eip1967 || bs.minimalProxy) flags |= FLAG_PROXY;
  }
  if (!fetched.source) {
    flags |= FLAG_BYTECODE_ONLY;
    floor = max(floor, "Medium");
    findings.push({ id: "F1-bytecode-only", title: "No verified source", severity: "Medium", source: "rule", explanation: "Only bytecode was available, so the review is limited. Bytecode-only contracts are Medium at best.", fix: "Paste the source or verify it on the explorer." });
  }
  if (fetched.sourceFrom === "pasted") {
    flags |= FLAG_SOURCE_ONLY;
    if (fetched.target) {
      floor = max(floor, "Medium");
      findings.push({ id: "F2-unproven-source", title: "Pasted source not proven to match deployed code", severity: "Medium", source: "rule", explanation: "The rating is bound to the address's real code hash, but the source was pasted, so it is Medium at best until explorer verification works on Aevum.", fix: "Verify the source on the explorer and rescan." });
    }
  }

  stage("ai-review");
  let llmStatus: Report["llmStatus"] = "skipped";
  let model: string | null = null;
  if (fetched.source && deps.llm) {
    const lr = await llmReview(deps.llm, sanitizedCode);
    llmStatus = lr.status;
    model = lr.model;
    findings.push(...lr.findings);
    if (lr.findings.some((f) => /social engineering/i.test(f.title))) flags |= FLAG_INJECTION;
  }

  let severity: Severity = floor;
  for (const f of findings) severity = max(severity, f.severity);
  if (flags & FLAG_PROXY) severity = max(severity, "Medium");

  const report: Report = {
    target: fetched.target ?? null,
    codehash: fetched.codehash ?? "0x",
    chainId: deps.chainId,
    severity,
    score: score(severity, findings),
    flags,
    findings: findings.sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity]),
    injectionAttempts,
    model,
    rulesVersion: RULES_VERSION,
    scannedAt: new Date().toISOString(),
    sourceFrom: fetched.sourceFrom,
    llmStatus,
  };

  if (llmStatus === "failed" && deps.failClosedOnLlmError !== false) {
    report.severity = max(report.severity, "High");
    report.findings.unshift({ id: "X1-fail-closed", title: "AI review failed: failing closed", severity: "High", source: "llm", explanation: "The AI review timed out or returned invalid output. The contract stays unrated on-chain and you were not charged.", fix: "Try again in a minute." });
    stage("failed", "ai-review");
    return { ok: false, report, reportHash: reportHash(report), fetched, onchain: { severity: 3, flags }, error: "AI review failed" };
  }

  return { ok: true, report, reportHash: reportHash(report), fetched, onchain: { severity: SEV_RANK[report.severity], flags } };
}

export { RANK_SEV };
