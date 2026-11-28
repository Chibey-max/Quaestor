export type Severity = "Low" | "Medium" | "High" | "Critical";
export const SEV_RANK: Record<Severity, number> = { Low: 1, Medium: 2, High: 3, Critical: 4 };
export const RANK_SEV: Severity[] = ["Low", "Low", "Medium", "High", "Critical"];

export type FindingSource = "rule" | "slither" | "llm" | "injection" | "bytecode";

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  source: FindingSource;
  location?: string;
  explanation: string;
  fix?: string;
}

export interface InjectionAttempt {
  where: "comment" | "natspec" | "string" | "identifier" | "decoded" | "joined-comments" | "classifier";
  excerpt: string;
  rule: string;
}

export interface ScanInput {
  /** Deployed contract address (bytecode + verified source if the explorer has it). */
  target?: `0x${string}`;
  /** Pasted Solidity source. */
  source?: string;
  /** Optional: bind pasted source to an address. */
  boundTo?: `0x${string}`;
}

export interface Fetched {
  target?: `0x${string}`;
  codehash?: `0x${string}`;
  bytecode?: `0x${string}`;
  source?: string;
  sourceFrom: "explorer" | "verified" | "pasted" | "none";
  contractName?: string;
}

export type Stage = "fetch" | "sanitize" | "checks" | "ai-review" | "publish" | "done" | "failed";

export interface Report {
  target: string | null;
  codehash: string;
  chainId: number;
  severity: Severity;
  score: number;
  flags: number;
  findings: Finding[];
  injectionAttempts: InjectionAttempt[];
  model: string | null;
  rulesVersion: string;
  scannedAt: string;
  sourceFrom: Fetched["sourceFrom"];
  llmStatus: "ok" | "skipped" | "failed";
  txRating?: string;
  txCapture?: string;
}

export const FLAG_PROXY = 1;
export const FLAG_INJECTION = 2;
export const FLAG_BYTECODE_ONLY = 4;
export const FLAG_SOURCE_ONLY = 8;
