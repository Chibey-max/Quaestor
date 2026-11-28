import type { ReasonName, DecisionName } from "./types.ts";

/**
 * One plain sentence per reason code, for toasts, the approvals inbox, the agent's tool results and the
 * demo stream. The judges' UX text asks for plain-language errors; every code has one.
 */
export const REASON_MESSAGES: Record<ReasonName, string> = {
  None: "Payment settled.",
  Frozen: "All agents are frozen. Unfreeze to resume.",
  Revoked: "This agent's session was revoked. Create a new session to let it pay again.",
  Expired: "This agent's session has expired.",
  Paused: "This agent was paused after 3 strikes in 24 hours. Resume it from the console.",
  InvalidPayee: "That payee isn't valid (empty, the vault, the token, or the agent itself). Strike recorded.",
  NeedsScan: "This is a smart contract Vigil hasn't checked yet. Scan it first.",
  RiskyContract: "Vigil rated this contract High or Critical. Payment blocked.",
  NeedsReview: "Vigil rated this contract Medium (or it is upgradeable). Sent to you for approval.",
  PayeeNotAllowed: "This agent can only pay addresses you approved. Strike recorded.",
  OverPerTxCap: "Above this agent's per-payment limit for its tier. Sent to you for approval.",
  OverWindowCap: "This agent hit its 24-hour budget. Sent to you for approval.",
  OverApprovalThreshold: "At or above your approval threshold. Sent to you for approval.",
  InsufficientBalance: "Your vault balance is too low for this payment. Deposit more tUSD8.",
  AncestorInactive: "The manager agent above this one is paused or revoked, so this sub-agent is stopped too.",
  UsesExhausted: "This one-time session has been used up.",
  CircuitBreaker: "Your agents hit the vault's 24-hour outflow cap. Every agent is paused until you reset it.",
  OwnerRejected: "You rejected this agent's request. Strike recorded.",
};

export const DECISION_LABELS: Record<DecisionName, string> = {
  Paid: "Paid",
  NeedsApproval: "Sent for approval",
  Blocked: "Blocked",
};

/** Human sentences for custom errors that a malformed call can revert with. */
export const ERROR_MESSAGES: Record<string, string> = {
  UnknownSession: "That session doesn't exist.",
  NotOwner: "Only the vault owner can do that.",
  NotAgent: "Only this session's agent key can do that.",
  NotOwnerOrGuardian: "Only the owner or their guardian can do that.",
  NotMerchant: "Only the merchant on this hold can do that (anyone can void it after it expires).",
  BadSignature: "The signature doesn't match this session's agent key.",
  DeadlinePassed: "The signed request expired before it reached the chain. Try again.",
  NonceUsed: "This signed request was already used.",
  ZeroAmount: "Amount must be more than zero.",
  InsufficientFree: "Not enough free balance (held funds can't be withdrawn).",
  BadParams: "Some settings are invalid. Check the tiers, caps and dates.",
  BadStatus: "That request or hold is no longer open.",
  TooEarly: "Too early: the timelock hasn't passed yet.",
  TooLate: "Too late: this has expired.",
  IsFrozen: "The owner is frozen. Unfreeze first.",
  PayeeRisky: "Vigil now rates this payee High or Critical, so it can't be paid.",
  NotScanner: "Only an authorized Vigil scanner key can do that.",
  NotRated: "The rating isn't on-chain yet.",
  AlreadyPaid: "This scan was already paid.",
  Underpaid: "The payment is below the scan price.",
  BadHold: "That hold doesn't match this scan.",
};

export function reasonMessage(reason: ReasonName): string {
  return REASON_MESSAGES[reason];
}
