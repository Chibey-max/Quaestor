import { keccak256, toHex, stringToHex, padHex, isHex, type Account, type Address, type Hex, type PublicClient } from "viem";
import {
  vaultDomain,
  treesDomain,
  paymentIntentTypes,
  holdIntentTypes,
  treePayTypes,
  REASON_MESSAGES,
  type Deployment,
} from "@quaestor/aevum";
import { createReader, type Reader } from "./reader.ts";
import type { RelayPayload, RelayResult } from "./relay.ts";
import type { Outcome } from "./events.ts";

/** Something that gets a signed payload on-chain: the HTTP relayer, or a local TxSender in scripts and tests. */
export interface Submitter {
  submit(p: RelayPayload): Promise<SubmitResult>;
}

export type SubmitResult = Omit<Outcome, "events"> & { events?: unknown[] };

/** POSTs to the web app's /api/relay. */
export class HttpRelayer implements Submitter {
  constructor(readonly url: string) {}
  async submit(p: RelayPayload): Promise<SubmitResult> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(p),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = String(body.message ?? body.error ?? `Relayer answered ${res.status}`);
      throw Object.assign(new Error(msg), { code: body.code, status: res.status });
    }
    return reviveOutcome(body);
  }
}

export function reviveOutcome(b: Record<string, unknown>): SubmitResult {
  return {
    ...(b as unknown as SubmitResult),
    requestId: b.requestId !== undefined ? BigInt(b.requestId as string) : undefined,
    holdId: b.holdId !== undefined ? BigInt(b.holdId as string) : undefined,
  };
}

/** Wrap a local relay() call as a Submitter. */
export function localSubmitter(fn: (p: RelayPayload) => Promise<RelayResult | SubmitResult>): Submitter {
  return { submit: async (p) => (await fn(p)) as SubmitResult };
}

export const randomNonce = (): Hex => toHex(crypto.getRandomValues(new Uint8Array(32)));

/** Any short string ref ("weather", an order id) -> bytes32. Hex bytes32 passes through. */
export function toRef(ref: string | Hex | undefined): Hex {
  if (!ref) return padHex("0x", { size: 32 });
  if (isHex(ref) && ref.length === 66) return ref;
  const hex = stringToHex(ref);
  return hex.length <= 66 ? padHex(hex, { size: 32, dir: "right" }) : keccak256(hex);
}

export interface AgentOpts {
  deployment: Deployment;
  client: PublicClient;
  /** The session key. Never the owner key; never holds funds or gas. */
  account: Account;
  sessionId: bigint;
  submitter: Submitter;
  /** Seconds a signed intent stays valid (default 120). */
  intentTtl?: number;
}

/**
 * The agent side of Quaestor. Signs EIP-712 intents with the session key and hands them to a relayer.
 * Every method returns a plain decision + reason + human message; policy violations never throw.
 */
export class QuaestorAgent {
  readonly reader: Reader;
  readonly d: Deployment;
  readonly address: Address;

  constructor(readonly opts: AgentOpts) {
    this.d = opts.deployment;
    this.reader = createReader(opts.client, opts.deployment);
    this.address = opts.account.address;
  }

  private deadline(): bigint {
    return BigInt(Math.floor(Date.now() / 1000) + (this.opts.intentTtl ?? 120));
  }

  async status() {
    return this.reader.status(this.opts.sessionId);
  }

  /** Free preflight through the vault's check(). */
  async check(to: Address, amount: bigint) {
    return this.reader.check(this.opts.sessionId, to, amount);
  }

  async pay(to: Address, amount: bigint, ref?: string): Promise<SubmitResult> {
    const msg = {
      sessionId: this.opts.sessionId,
      to,
      amount,
      ref: toRef(ref),
      nonce: randomNonce(),
      deadline: this.deadline(),
    };
    const sig = await this.sign(vaultDomain(this.d.chainId, this.d.vault), paymentIntentTypes, "PaymentIntent", msg);
    return this.opts.submitter.submit({
      kind: "pay",
      sessionId: msg.sessionId.toString(),
      to,
      amount: amount.toString(),
      ref: msg.ref,
      nonce: msg.nonce,
      deadline: msg.deadline.toString(),
      sig,
    });
  }

  /** Reserve funds for a pay-on-delivery merchant; the merchant captures what it delivers. */
  async hold(merchant: Address, amount: bigint, ref?: string, ttlSeconds = 600): Promise<SubmitResult> {
    const msg = {
      sessionId: this.opts.sessionId,
      merchant,
      amount,
      ref: toRef(ref),
      ttl: BigInt(ttlSeconds),
      nonce: randomNonce(),
      deadline: this.deadline(),
    };
    const sig = await this.sign(vaultDomain(this.d.chainId, this.d.vault), holdIntentTypes, "HoldIntent", msg);
    return this.opts.submitter.submit({
      kind: "hold",
      sessionId: msg.sessionId.toString(),
      merchant,
      amount: amount.toString(),
      ref: msg.ref,
      ttl: msg.ttl.toString(),
      nonce: msg.nonce,
      deadline: msg.deadline.toString(),
      sig,
    });
  }

  /** Sign a hold without submitting it (402 sellers submit it themselves through the relayer). */
  async signHold(merchant: Address, amount: bigint, ref?: string, ttlSeconds = 600): Promise<Extract<RelayPayload, { kind: "hold" }>> {
    const msg = {
      sessionId: this.opts.sessionId,
      merchant,
      amount,
      ref: toRef(ref),
      ttl: BigInt(ttlSeconds),
      nonce: randomNonce(),
      deadline: this.deadline(),
    };
    const sig = await this.sign(vaultDomain(this.d.chainId, this.d.vault), holdIntentTypes, "HoldIntent", msg);
    return {
      kind: "hold",
      sessionId: msg.sessionId.toString(),
      merchant,
      amount: amount.toString(),
      ref: msg.ref,
      ttl: msg.ttl.toString(),
      nonce: msg.nonce,
      deadline: msg.deadline.toString(),
      sig,
    };
  }

  async rating(target: Address) {
    return this.reader.rating(target);
  }

  private async sign(domain: object, types: object, primaryType: string, message: object): Promise<Hex> {
    const a = this.opts.account;
    if (!a.signTypedData) throw new Error("This account cannot sign typed data");
    return a.signTypedData({ domain, types, primaryType, message } as never);
  }
}

/** A node in a budget tree pays through QuaestorTrees. */
export async function signTreePay(
  account: Account,
  d: Deployment,
  nodeId: bigint,
  to: Address,
  amount: bigint,
  ref?: string,
  ttl = 120,
): Promise<Extract<RelayPayload, { kind: "treePay" }>> {
  if (!d.trees) throw new Error("TREES_ADDRESS not set");
  const msg = { nodeId, to, amount, ref: toRef(ref), nonce: randomNonce(), deadline: BigInt(Math.floor(Date.now() / 1000) + ttl) };
  const sig = await account.signTypedData!({
    domain: treesDomain(d.chainId, d.trees),
    types: treePayTypes,
    primaryType: "TreePay",
    message: msg,
  } as never);
  return {
    kind: "treePay",
    nodeId: nodeId.toString(),
    to,
    amount: amount.toString(),
    ref: msg.ref,
    nonce: msg.nonce,
    deadline: msg.deadline.toString(),
    sig,
  };
}

export function describe(r: SubmitResult): string {
  if (r.decision === "Paid") return "Paid.";
  return REASON_MESSAGES[r.reason];
}
