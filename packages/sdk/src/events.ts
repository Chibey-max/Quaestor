import { decodeEventLog, type Log, type TransactionReceipt } from "viem";
import {
  quaestorVaultAbi,
  quaestorTreesAbi,
  vigilRegistryAbi,
  vigilCheckoutAbi,
  reasonName,
  decisionName,
  REASON_MESSAGES,
  type ReasonName,
  type DecisionName,
} from "@quaestor/aevum";

export interface DecodedEvent {
  name: string;
  args: Record<string, unknown>;
  address: `0x${string}`;
  txHash?: `0x${string}`;
  blockNumber?: bigint;
  logIndex?: number;
}

const ABIS = [quaestorVaultAbi, quaestorTreesAbi, vigilRegistryAbi, vigilCheckoutAbi] as const;

/** Decode any Quaestor or Vigil log; unknown logs are skipped. */
export function decodeLogs(logs: readonly Log[]): DecodedEvent[] {
  const out: DecodedEvent[] = [];
  for (const log of logs) {
    for (const abi of ABIS) {
      try {
        const d = decodeEventLog({ abi, data: log.data, topics: log.topics, strict: false }) as {
          eventName: string;
          args: Record<string, unknown>;
        };
        out.push({
          name: d.eventName,
          args: d.args ?? {},
          address: log.address,
          txHash: log.transactionHash ?? undefined,
          blockNumber: log.blockNumber ?? undefined,
          logIndex: log.logIndex ?? undefined,
        });
        break;
      } catch {
        /* try next abi */
      }
    }
  }
  return out;
}

/** What a pay / hold transaction did, read from its receipt. */
export interface Outcome {
  decision: DecisionName;
  reason: ReasonName;
  message: string;
  txHash: `0x${string}`;
  requestId?: bigint;
  holdId?: bigint;
  promoted?: { from: number; to: number };
  demoted?: { from: number; to: number; reason: ReasonName };
  paused?: boolean;
  breakerTripped?: boolean;
  events: DecodedEvent[];
}

export function outcomeFromReceipt(receipt: TransactionReceipt): Outcome {
  const events = decodeLogs(receipt.logs);
  let decision: DecisionName = "Blocked";
  let reason: ReasonName = "None";
  const o: Partial<Outcome> = {};
  for (const e of events) {
    const a = e.args;
    switch (e.name) {
      case "Paid":
      case "Deposited":
      case "HoldAuthorized":
        decision = "Paid";
        if (e.name === "HoldAuthorized") o.holdId = a.holdId as bigint;
        break;
      case "ApprovalRequested":
        decision = "NeedsApproval";
        reason = reasonName(a.reason as number);
        o.requestId = a.reqId as bigint;
        break;
      case "PaymentBlocked":
      case "NodeBlocked": {
        const r = reasonName(a.reason as number);
        reason = r;
        // Holds over limits are declined with PaymentBlocked but are approval-class reasons.
        decision = ["OverPerTxCap", "OverWindowCap", "OverApprovalThreshold", "NeedsReview"].includes(r)
          ? "NeedsApproval"
          : "Blocked";
        break;
      }
      case "NodePaid":
        decision = decisionName(a.decision as number);
        reason = reasonName(a.reason as number);
        break;
      case "Promoted":
        o.promoted = { from: Number(a.from), to: Number(a.to) };
        break;
      case "Demoted":
        o.demoted = { from: Number(a.from), to: Number(a.to), reason: reasonName(a.reason as number) };
        break;
      case "SessionPaused":
      case "NodePaused":
        o.paused = true;
        break;
      case "BreakerTripped":
        o.breakerTripped = true;
        break;
    }
  }
  return {
    decision,
    reason,
    message: decision === "Paid" ? REASON_MESSAGES.None : REASON_MESSAGES[reason],
    txHash: receipt.transactionHash,
    events,
    ...o,
  };
}
