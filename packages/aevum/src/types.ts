/** Mirrors of the Solidity enums in contracts/src/QuaestorTypes.sol. Order matters. */

export const REASONS = [
  "None",
  "Frozen",
  "Revoked",
  "Expired",
  "Paused",
  "InvalidPayee",
  "NeedsScan",
  "RiskyContract",
  "NeedsReview",
  "PayeeNotAllowed",
  "OverPerTxCap",
  "OverWindowCap",
  "OverApprovalThreshold",
  "InsufficientBalance",
  "AncestorInactive",
  "UsesExhausted",
  "CircuitBreaker",
  "OwnerRejected",
] as const;
export type ReasonName = (typeof REASONS)[number];

export const DECISIONS = ["Paid", "NeedsApproval", "Blocked"] as const;
export type DecisionName = (typeof DECISIONS)[number];

export const MODES = ["Earned", "Fixed", "OneTime"] as const;
export type ModeName = (typeof MODES)[number];

export const PAYEE_MODES = ["Allowlist", "Open"] as const;
export const SPEEDS = ["Standard", "Cautious", "Fast", "Demo"] as const;
export type SpeedName = (typeof SPEEDS)[number];

export const REQUEST_STATUSES = ["None", "Pending", "Queued", "Executed", "Rejected", "Cancelled", "Expired"] as const;
export const HOLD_STATUSES = ["None", "Open", "Captured", "Voided"] as const;

export const TIER_NAMES = ["Probation", "Trial", "Trusted", "Senior", "Principal"] as const;

export const SEVERITIES = ["Unrated", "Low", "Medium", "High", "Critical"] as const;
export type SeverityName = (typeof SEVERITIES)[number];

export const FLAGS = { proxy: 1, injection: 2, bytecodeOnly: 4, sourceOnly: 8 } as const;

export const reasonName = (n: number | bigint): ReasonName => REASONS[Number(n)] ?? "None";
export const decisionName = (n: number | bigint): DecisionName => DECISIONS[Number(n)] ?? "Blocked";
export const severityName = (n: number | bigint): SeverityName => SEVERITIES[Number(n)] ?? "Unrated";

export function flagNames(flags: number): string[] {
  const out: string[] = [];
  if (flags & FLAGS.proxy) out.push("upgradeable proxy");
  if (flags & FLAGS.injection) out.push("injection attempt found");
  if (flags & FLAGS.bytecodeOnly) out.push("bytecode only");
  if (flags & FLAGS.sourceOnly) out.push("source only");
  return out;
}

/** Strikes recorded by the vault for these reasons (see the evaluation order in the PRD). */
export const STRIKE_REASONS: ReadonlySet<ReasonName> = new Set([
  "InvalidPayee",
  "RiskyContract",
  "PayeeNotAllowed",
  "OwnerRejected",
]);

/** The default Gradus ladder, in tUSD8 base units (6 decimals). Mirrors QuaestorVault.defaultRung. */
export const DEFAULT_LADDER = [
  { tier: 0, name: "Probation", perTxCap: 100_000n, windowCap: 500_000n, promoteAfter: 5, minAge: 3600 },
  { tier: 1, name: "Trial", perTxCap: 500_000n, windowCap: 2_000_000n, promoteAfter: 10, minAge: 6 * 3600 },
  { tier: 2, name: "Trusted", perTxCap: 2_000_000n, windowCap: 10_000_000n, promoteAfter: 20, minAge: 24 * 3600 },
  { tier: 3, name: "Senior", perTxCap: 10_000_000n, windowCap: 50_000_000n, promoteAfter: 40, minAge: 72 * 3600 },
  { tier: 4, name: "Principal", perTxCap: 50_000_000n, windowCap: 250_000_000n, promoteAfter: 0, minAge: 0 },
] as const;
