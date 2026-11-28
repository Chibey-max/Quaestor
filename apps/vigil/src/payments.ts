import { keccak256, encodePacked, recoverTypedDataAddress, type Address, type Hex, type PublicClient } from "viem";
import { quaestorVaultAbi, receiveWithAuthorizationTypes, tusd8Domain, type Deployment } from "@quaestor/aevum";

export const nonceForScan = (scanId: Hex): Hex => keccak256(encodePacked(["bytes32"], [scanId]));

export interface PersonPayment {
  scheme: "eip3009-authorize-capture";
  scanId: Hex;
  authorization: { from: Address; to: Address; value: string; validAfter: string; validBefore: string; nonce: Hex };
  signature: Hex;
}

export interface AgentPayment {
  scheme: "quaestor-hold";
  scanId: Hex;
  sessionId: string;
  holdId: string;
}

export type Payment = PersonPayment | AgentPayment;

const authStateAbi = [
  { type: "function", name: "authorizationState", stateMutability: "view", inputs: [{ name: "a", type: "address" }, { name: "n", type: "bytes32" }], outputs: [{ name: "", type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
] as const;

/**
 * Verify a person's EIP-3009 authorization off-chain: nothing moves yet. The signature is only submitted
 * (by captureScan) after the rating is on-chain.
 */
export async function verifyPersonPayment(client: PublicClient, d: Deployment, p: PersonPayment, price: bigint): Promise<string | null> {
  const a = p.authorization;
  if (a.to.toLowerCase() !== d.vigilCheckout.toLowerCase()) return "Authorization must be to VigilCheckout";
  if (BigInt(a.value) < price) return "Authorization is below the scan price";
  if (a.nonce.toLowerCase() !== nonceForScan(p.scanId).toLowerCase()) return "Authorization nonce is not bound to this scan";
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (BigInt(a.validBefore) < now + 120n) return "Authorization expires too soon";
  if (BigInt(a.validAfter) >= now) return "Authorization is not valid yet";
  const signer = await recoverTypedDataAddress({
    domain: tusd8Domain(d.chainId, d.tusd8),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce },
    signature: p.signature,
  });
  if (signer.toLowerCase() !== a.from.toLowerCase()) return "Signature does not match the payer";
  const [used, bal] = await Promise.all([
    client.readContract({ address: d.tusd8, abi: authStateAbi, functionName: "authorizationState", args: [a.from, a.nonce] }),
    client.readContract({ address: d.tusd8, abi: authStateAbi, functionName: "balanceOf", args: [a.from] }),
  ]);
  if (used) return "This authorization was already used";
  if (bal < BigInt(a.value)) return "Payer's tUSD8 balance is too low";
  return null;
}

/** Verify an agent's Quaestor hold: merchant = VigilCheckout, ref = scanId, open, enough, not about to expire. */
export async function verifyAgentPayment(client: PublicClient, d: Deployment, p: AgentPayment, price: bigint): Promise<string | null> {
  const h = await client.readContract({ address: d.vault, abi: quaestorVaultAbi, functionName: "getHold", args: [BigInt(p.holdId)] });
  if (h.merchant.toLowerCase() !== d.vigilCheckout.toLowerCase()) return "Hold merchant is not VigilCheckout";
  if (h.ref.toLowerCase() !== p.scanId.toLowerCase()) return "Hold is not for this scan";
  if (h.status !== 1) return "Hold is not open";
  if (h.amount < price) return "Hold is below the scan price";
  if (BigInt(h.expiresAt) < BigInt(Math.floor(Date.now() / 1000) + 90)) return "Hold expires too soon";
  if (h.sessionId.toString() !== p.sessionId) return "Hold belongs to another session";
  return null;
}
