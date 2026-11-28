import type { Address, Hex } from "viem";
import { TUSD8_DOMAIN } from "./chain.ts";

/** EIP-712 domain of QuaestorVault: bound to chain id and vault address, so a signature can't be replayed elsewhere. */
export const vaultDomain = (chainId: number, vault: Address) =>
  ({ name: "Quaestor", version: "1", chainId, verifyingContract: vault }) as const;

export const treesDomain = (chainId: number, trees: Address) =>
  ({ name: "QuaestorTrees", version: "1", chainId, verifyingContract: trees }) as const;

export const tusd8Domain = (chainId: number, token: Address) =>
  ({ ...TUSD8_DOMAIN, chainId, verifyingContract: token }) as const;

export const paymentIntentTypes = {
  PaymentIntent: [
    { name: "sessionId", type: "uint256" },
    { name: "to", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "ref", type: "bytes32" },
    { name: "nonce", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const holdIntentTypes = {
  HoldIntent: [
    { name: "sessionId", type: "uint256" },
    { name: "merchant", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "ref", type: "bytes32" },
    { name: "ttl", type: "uint256" },
    { name: "nonce", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const treePayTypes = {
  TreePay: [
    { name: "nodeId", type: "uint256" },
    { name: "to", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "ref", type: "bytes32" },
    { name: "nonce", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const treeChildTypes = {
  TreeChild: [
    { name: "parentNode", type: "uint256" },
    { name: "childAgent", type: "address" },
    { name: "perTxCap", type: "uint256" },
    { name: "windowCap", type: "uint256" },
    { name: "expiresAt", type: "uint256" },
    { name: "payeesHash", type: "bytes32" },
    { name: "nonce", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const treeRevokeTypes = {
  TreeRevoke: [
    { name: "nodeId", type: "uint256" },
    { name: "byNode", type: "uint256" },
    { name: "nonce", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** EIP-3009 ReceiveWithAuthorization: only `to` (the contract) can pull it, so nobody can front-run it. */
export const receiveWithAuthorizationTypes = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface PaymentIntent {
  sessionId: bigint;
  to: Address;
  amount: bigint;
  ref: Hex;
  nonce: Hex;
  deadline: bigint;
}

export interface HoldIntent {
  sessionId: bigint;
  merchant: Address;
  amount: bigint;
  ref: Hex;
  ttl: bigint;
  nonce: Hex;
  deadline: bigint;
}

export interface ReceiveAuthorization {
  from: Address;
  to: Address;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: Hex;
}
