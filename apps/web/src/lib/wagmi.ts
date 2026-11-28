"use client";
import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { http } from "wagmi";
import { aevum } from "@quaestor/aevum";

/**
 * Wallets: any EVM wallet works once Aevum is added (MetaMask, Rabby, Coinbase Wallet, WalletConnect for mobile).
 * Transactions are sent as legacy (type 0), as the Aevum starter kit does: pass `type: "legacy"` to writeContract.
 */
export const wagmiConfig = getDefaultConfig({
  appName: "Quaestor",
  projectId: process.env.NEXT_PUBLIC_WC_PROJECT_ID || "quaestor-dev",
  chains: [aevum],
  transports: { [aevum.id]: http(process.env.NEXT_PUBLIC_AEVUM_RPC_URL ?? "https://rpc-test.qday.info") },
  ssr: true,
});

export { addAevumChainParams, watchTusd8Params } from "@quaestor/aevum";
