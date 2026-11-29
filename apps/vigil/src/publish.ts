import { hexToSignature, type Hex } from "viem";
import { vigilRegistryAbi, vigilCheckoutAbi, TxSender, type Deployment } from "@quaestor/aevum";
import { decodeLogs } from "@quaestor/sdk";
import type { PipelineResult } from "./pipeline/index.ts";
import type { Payment } from "./payments.ts";

export interface Published {
  txRating: Hex;
  codehash: Hex;
  downgradePending: boolean;
}

/**
 * Write the rating. A deployed target is rated by address (the registry reads the code hash on-chain, so the
 * scanner can't mislabel it). Pasted source without an address is recorded under keccak256(source) with the
 * source-only flag: public, but the vault never matches it to a payee.
 */
export async function publishRating(scanner: TxSender, d: Deployment, r: PipelineResult): Promise<Published> {
  const { severity, flags } = r.onchain;
  let receipt;
  if (r.fetched.target && r.fetched.codehash) {
    ({ receipt } = await scanner.write({
      address: d.vigilRegistry,
      abi: vigilRegistryAbi as never,
      functionName: "recordAddress",
      args: [r.fetched.target, severity, flags, r.reportHash],
    }));
  } else {
    ({ receipt } = await scanner.write({
      address: d.vigilRegistry,
      abi: vigilRegistryAbi as never,
      functionName: "record",
      args: [r.fetched.codehash!, severity, flags, r.reportHash],
    }));
  }
  const ev = decodeLogs(receipt.logs);
  // Use the code hash the registry actually stored: recordAddress reads EXTCODEHASH on-chain, and on Aevum
  // that differs from keccak256(runtime code) computed off-chain, so capturing with ours failed with NotRated.
  const onchain = ev.find((e) => e.name === "Rated" || e.name === "DowngradeProposed")?.args?.codehash as Hex | undefined;
  return {
    txRating: receipt.transactionHash,
    codehash: onchain ?? (r.fetched.codehash as Hex),
    downgradePending: ev.some((e) => e.name === "DowngradeProposed"),
  };
}

/** Capture the scan fee only after the rating is on-chain. */
export async function captureFee(scanner: TxSender, d: Deployment, payment: Payment, codehash: Hex): Promise<Hex> {
  if (payment.scheme === "eip3009-authorize-capture") {
    const a = payment.authorization;
    const { r, s, v, yParity } = hexToSignature(payment.signature);
    const vv = v !== undefined ? Number(v) : 27 + (yParity ?? 0);
    const { receipt } = await scanner.write({
      address: d.vigilCheckout,
      abi: vigilCheckoutAbi as never,
      functionName: "captureScan",
      args: [payment.scanId, codehash, a.from, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), vv, r, s],
    });
    return receipt.transactionHash;
  }
  const { receipt } = await scanner.write({
    address: d.vigilCheckout,
    abi: vigilCheckoutAbi as never,
    functionName: "captureAgentScan",
    args: [BigInt(payment.holdId), payment.scanId, codehash],
  });
  return receipt.transactionHash;
}

/** A failed agent scan releases the hold. A person's failed scan needs nothing: the signature just expires. */
export async function voidAgentScan(scanner: TxSender, d: Deployment, holdId: string): Promise<Hex> {
  const { receipt } = await scanner.write({
    address: d.vigilCheckout,
    abi: vigilCheckoutAbi as never,
    functionName: "voidAgentScan",
    args: [BigInt(holdId)],
  });
  return receipt.transactionHash;
}
