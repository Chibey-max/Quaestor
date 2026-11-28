import { hexToSignature, isAddress, isHex, type Address, type Hex } from "viem";
import { quaestorVaultAbi, quaestorTreesAbi, TxSender, revertName, ERROR_MESSAGES, type Deployment, type TxUpdate } from "@quaestor/aevum";
import { outcomeFromReceipt, type Outcome } from "./events.ts";

/** What agents (or the owner, for gasless deposits) send to the relayer. All numbers are decimal strings. */
export type RelayPayload =
  | { kind: "pay"; sessionId: string; to: Address; amount: string; ref: Hex; nonce: Hex; deadline: string; sig: Hex }
  | { kind: "hold"; sessionId: string; merchant: Address; amount: string; ref: Hex; ttl: string; nonce: Hex; deadline: string; sig: Hex }
  | { kind: "treePay"; nodeId: string; to: Address; amount: string; ref: Hex; nonce: Hex; deadline: string; sig: Hex }
  | { kind: "deposit"; from: Address; amount: string; validAfter: string; validBefore: string; nonce: Hex; sig: Hex };

export class RelayError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const isBytes32 = (h: unknown): h is Hex => typeof h === "string" && isHex(h) && h.length === 66;
const isUint = (s: unknown): s is string => typeof s === "string" && /^\d{1,78}$/.test(s);

/** Strict shape check: the relayer only ever builds calls to the vault or trees contract itself. */
export function validatePayload(p: unknown): RelayPayload {
  const x = p as Record<string, unknown>;
  const bad = (f: string) => {
    throw new RelayError(`Invalid field: ${f}`, "BadPayload");
  };
  if (!x || typeof x !== "object") bad("body");
  if (!isHex(x.sig as string)) bad("sig");
  switch (x.kind) {
    case "pay":
      if (!isUint(x.sessionId)) bad("sessionId");
      if (!isAddress(x.to as string)) bad("to");
      break;
    case "hold":
      if (!isUint(x.sessionId)) bad("sessionId");
      if (!isAddress(x.merchant as string)) bad("merchant");
      if (!isUint(x.ttl)) bad("ttl");
      break;
    case "treePay":
      if (!isUint(x.nodeId)) bad("nodeId");
      if (!isAddress(x.to as string)) bad("to");
      break;
    case "deposit":
      if (!isAddress(x.from as string)) bad("from");
      if (!isUint(x.validAfter)) bad("validAfter");
      if (!isUint(x.validBefore)) bad("validBefore");
      break;
    default:
      bad("kind");
  }
  if (!isUint(x.amount)) bad("amount");
  if (!isBytes32(x.nonce)) bad("nonce");
  if (x.kind !== "deposit") {
    if (!isBytes32(x.ref)) bad("ref");
    if (!isUint(x.deadline)) bad("deadline");
  }
  return x as unknown as RelayPayload;
}

/** The agent address a payload must be signed by is checked on-chain; this returns a rate-limit key. */
export function payloadKey(p: RelayPayload): string {
  switch (p.kind) {
    case "pay":
    case "hold":
      return `session:${p.sessionId}`;
    case "treePay":
      return `node:${p.nodeId}`;
    case "deposit":
      return `owner:${p.from.toLowerCase()}`;
  }
}

export interface RelayResult extends Outcome {
  ok: true;
}

/**
 * Submit a signed payload: simulate first (a malformed call reverts there and costs no gas), then send as a
 * legacy tx through the relayer's nonce queue, then read the decision from the receipt.
 */
export async function relay(
  sender: TxSender,
  d: Deployment,
  p: RelayPayload,
  onUpdate?: (u: TxUpdate) => void,
): Promise<RelayResult | (Omit<RelayResult, "events"> & { events: [] })> {
  let call: { address: Address; abi: typeof quaestorVaultAbi | typeof quaestorTreesAbi; functionName: string; args: unknown[] };
  switch (p.kind) {
    case "pay":
      call = {
        address: d.vault,
        abi: quaestorVaultAbi,
        functionName: "payWithSig",
        args: [BigInt(p.sessionId), p.to, BigInt(p.amount), p.ref, p.nonce, BigInt(p.deadline), p.sig],
      };
      break;
    case "hold":
      call = {
        address: d.vault,
        abi: quaestorVaultAbi,
        functionName: "authorizeHoldWithSig",
        args: [BigInt(p.sessionId), p.merchant, BigInt(p.amount), p.ref, BigInt(p.ttl), p.nonce, BigInt(p.deadline), p.sig],
      };
      break;
    case "treePay":
      if (!d.trees) throw new RelayError("Budget trees are not deployed", "NoTrees", 404);
      call = {
        address: d.trees,
        abi: quaestorTreesAbi,
        functionName: "pay",
        args: [BigInt(p.nodeId), p.to, BigInt(p.amount), p.ref, p.nonce, BigInt(p.deadline), p.sig],
      };
      break;
    case "deposit": {
      const { r, s, v, yParity } = hexToSignature(p.sig);
      const vv = v !== undefined ? Number(v) : 27 + (yParity ?? 0);
      call = {
        address: d.vault,
        abi: quaestorVaultAbi,
        functionName: "depositWithAuthorization",
        args: [p.from, BigInt(p.amount), BigInt(p.validAfter), BigInt(p.validBefore), p.nonce, vv, r, s],
      };
      break;
    }
  }
  try {
    const { receipt } = await sender.write({ ...call, abi: call.abi as never, onUpdate });
    return { ok: true, ...outcomeFromReceipt(receipt) };
  } catch (err) {
    const name = revertName(err);
    if (name) throw new RelayError(ERROR_MESSAGES[name] ?? name, name, 422);
    throw err;
  }
}
