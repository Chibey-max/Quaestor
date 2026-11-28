export { REASON_MESSAGES, DECISION_LABELS, ERROR_MESSAGES, TIER_NAMES, SEVERITIES, DEFAULT_LADDER, fmtUsd, formatUsd, parseUsd, explorerTx, explorerAddress, flagNames, reasonName, severityName } from "@quaestor/aevum";
export { ownerCalls, merchantCalls, previewCall } from "@quaestor/sdk";

/** "in 4m 10s" style countdowns for the timelock pill. */
export function countdown(seconds: number): string {
  if (seconds <= 0) return "ready";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}
