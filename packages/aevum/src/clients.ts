import { createPublicClient, createWalletClient, http, type Account, type PublicClient, type WalletClient } from "viem";
import { chainFor } from "./chain.ts";
import type { Deployment } from "./deployment.ts";

/** HTTPS only: Aevum has no dependable WebSocket endpoint, so everything polls. */
export function publicClientFor(d: Pick<Deployment, "chainId" | "rpcUrl">): PublicClient {
  return createPublicClient({
    chain: chainFor(d.chainId, d.rpcUrl),
    transport: http(d.rpcUrl, { retryCount: 3, retryDelay: 500, timeout: 20_000 }),
    pollingInterval: 2_000,
  }) as PublicClient;
}

export function walletClientFor(d: Pick<Deployment, "chainId" | "rpcUrl">, account: Account): WalletClient {
  return createWalletClient({
    account,
    chain: chainFor(d.chainId, d.rpcUrl),
    transport: http(d.rpcUrl, { retryCount: 2, retryDelay: 500, timeout: 30_000 }),
  });
}
