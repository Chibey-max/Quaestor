import { maxUint256, type Address, type Hex } from "viem";
import { quaestorVaultAbi, quaestorTreesAbi, MODES, PAYEE_MODES, SPEEDS, type ModeName, type SpeedName, type Deployment } from "@quaestor/aevum";

const erc20ApproveAbi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

/** A contract call description that works with wagmi's writeContract and with TxSender.write. */
export interface Call {
  address: Address;
  abi: readonly unknown[];
  functionName: string;
  args: readonly unknown[];
}

export interface NewSessionInput {
  agent: Address;
  mode?: ModeName;
  payeeMode?: "Allowlist" | "Open";
  speed?: SpeedName;
  startTier?: number;
  ceilingTier?: number;
  /** unix seconds; 0 = never */
  expiresAt?: bigint;
  approvalThreshold?: bigint;
  timelockThreshold?: bigint;
  timelockDelay?: number;
  fixedPerTxCap?: bigint;
  fixedWindowCap?: bigint;
  maxUses?: number;
  payees?: Address[];
}

/** Owner actions, one builder per vault function. The UI shows a decoded preview of each before signing. */
export function ownerCalls(d: Deployment) {
  const v = (functionName: string, args: readonly unknown[]): Call => ({ address: d.vault, abi: quaestorVaultAbi, functionName, args });
  return {
    approveToken: (amount: bigint = maxUint256): Call => ({ address: d.tusd8, abi: erc20ApproveAbi, functionName: "approve", args: [d.vault, amount] }),
    deposit: (amount: bigint) => v("deposit", [amount]),
    withdraw: (amount: bigint, to: Address = "0x0000000000000000000000000000000000000000") => v("withdraw", [amount, to]),
    createSession: (s: NewSessionInput) =>
      v("createSession", [
        s.agent,
        {
          mode: MODES.indexOf(s.mode ?? "Earned"),
          payeeMode: PAYEE_MODES.indexOf(s.payeeMode ?? "Allowlist"),
          speed: SPEEDS.indexOf(s.speed ?? "Standard"),
          startTier: s.startTier ?? 0,
          ceilingTier: s.ceilingTier ?? 4,
          expiresAt: s.expiresAt ?? 0n,
          approvalThreshold: s.approvalThreshold ?? 0n,
          timelockThreshold: s.timelockThreshold ?? 0n,
          timelockDelay: s.timelockDelay ?? 0,
          fixedPerTxCap: s.fixedPerTxCap ?? 0n,
          fixedWindowCap: s.fixedWindowCap ?? 0n,
          maxUses: s.maxUses ?? 0,
        },
        s.payees ?? [],
      ]),
    setPayees: (id: bigint, payees: Address[], ok: boolean) => v("setPayees", [id, payees, ok]),
    updateSession: (id: bigint, a: { approvalThreshold: bigint; timelockThreshold: bigint; timelockDelay: number; expiresAt: bigint; ceilingTier: number }) =>
      v("updateSession", [id, a.approvalThreshold, a.timelockThreshold, a.timelockDelay, a.expiresAt, a.ceilingTier]),
    revokeSession: (id: bigint) => v("revokeSession", [id]),
    resumeSession: (id: bigint) => v("resumeSession", [id]),
    setTier: (id: bigint, tier: number) => v("setTier", [id, tier]),
    rotateAgentKey: (id: bigint, newAgent: Address) => v("rotateAgentKey", [id, newAgent]),
    grantBudget: (id: bigint, payees: Address[], amount: bigint, expiresAt: bigint) => v("grantBudget", [id, payees, amount, expiresAt]),
    setLadder: (rungs: { perTxCap: bigint; windowCap: bigint; promoteAfter: number; minAge: number }[]) => v("setLadder", [rungs]),
    setGuardian: (g: Address) => v("setGuardian", [g]),
    setOutflowCap: (cap: bigint) => v("setOutflowCap", [cap]),
    resetBreaker: () => v("resetBreaker", []),
    freeze: (owner: Address) => v("freeze", [owner]),
    unfreeze: () => v("unfreeze", []),
    approve: (reqId: bigint) => v("approve", [reqId]),
    reject: (reqId: bigint) => v("reject", [reqId]),
    cancel: (reqId: bigint) => v("cancel", [reqId]),
    execute: (reqId: bigint) => v("execute", [reqId]),
    expireRequest: (reqId: bigint) => v("expireRequest", [reqId]),
    voidHold: (holdId: bigint) => v("voidHold", [holdId]),
    registerTree: (sessionId: bigint, lead: Address): Call => {
      if (!d.trees) throw new Error("TREES_ADDRESS not set");
      return { address: d.trees, abi: quaestorTreesAbi, functionName: "registerTree", args: [sessionId, lead] };
    },
  };
}

/** Merchant actions (demo shops and any 402 seller). */
export function merchantCalls(d: Deployment) {
  return {
    capture: (holdId: bigint, amount: bigint): Call => ({ address: d.vault, abi: quaestorVaultAbi, functionName: "captureHold", args: [holdId, amount] }),
    void: (holdId: bigint): Call => ({ address: d.vault, abi: quaestorVaultAbi, functionName: "voidHold", args: [holdId] }),
  };
}

/** Human-readable preview of a call, shown before the wallet prompt ("check that your wallet shows the same values"). */
export function previewCall(c: Call): { action: string; fields: [string, string][] } {
  const fields: [string, string][] = c.args.map((a, i) => [`arg${i}`, typeof a === "object" ? JSON.stringify(a, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) : String(a)]);
  return { action: c.functionName, fields };
}

export type Hex32 = Hex;
