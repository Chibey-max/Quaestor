"use client";
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { injectedWallet, metaMaskWallet, rabbyWallet, coinbaseWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { defineChain } from "viem";
import { anvil } from "viem/chains";
import { aevum } from "@quaestor/aevum";

const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 44005);
const rpc = process.env.NEXT_PUBLIC_AEVUM_RPC_URL ?? (chainId === 31337 ? "http://127.0.0.1:8545" : "https://rpc-test.qday.info");

/** The chain the app runs on: Aevum 44005, or local anvil (31337) for the no-faucet reproduction. */
export const appChain =
  chainId === 31337 ? defineChain({ ...anvil, rpcUrls: { default: { http: [rpc] } } }) : defineChain({ ...aevum, rpcUrls: { default: { http: [rpc] } } });

/**
 * Wallets: any EVM wallet works once Aevum is added (MetaMask, Rabby, Coinbase Wallet, WalletConnect for mobile).
 * Transactions are sent as legacy (type 0), as Aevum expects.
 */
const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "00000000000000000000000000000000";
const connectors = connectorsForWallets(
  [
    // "Browser Wallet" picks up any injected or EIP-6963 wallet (MetaMask, Rabby, OKX, Brave, ...).
    { groupName: "Installed", wallets: [injectedWallet] },
    { groupName: "Popular", wallets: [metaMaskWallet, rabbyWallet, coinbaseWallet, walletConnectWallet] },
  ],
  { appName: "Quaestor", projectId },
);

export const wagmiConfig = createConfig({
  connectors,
  chains: [appChain],
  transports: { [appChain.id]: http(rpc) } as Record<number, ReturnType<typeof http>>,
  ssr: true,
});

export { addAevumChainParams, watchTusd8Params } from "@quaestor/aevum";
