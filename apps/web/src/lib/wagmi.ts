"use client";
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { injectedWallet, rabbyWallet, walletConnectWallet, metaMaskWallet, trustWallet, rainbowWallet } from "@rainbow-me/rainbowkit/wallets";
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
 * Wallets: any EVM wallet works once Aevum is added (MetaMask, Rabby and other extensions, WalletConnect for mobile).
 * Transactions are sent as legacy (type 0), as Aevum expects.
 */
const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "00000000000000000000000000000000";
// A phone browser has no extension wallet: offer the wallet apps instead, which open via deep link.
const mobileNoExtension =
  typeof window !== "undefined" && !(window as unknown as { ethereum?: unknown }).ethereum && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const connectors = connectorsForWallets(
  mobileNoExtension
    ? [{ groupName: "Wallet apps", wallets: [metaMaskWallet, trustWallet, rainbowWallet, walletConnectWallet] }]
    : [
        // Installed wallets (MetaMask, Rabby, OKX, Brave, ...) are found through EIP-6963 and connect through the
        // extension directly. MetaMask's SDK connector is left out on desktop on purpose: on a slow network it took
        // ~15 s to reconnect after a reload, and every action in that window failed with "connect a wallet".
        // Coinbase Wallet's SDK is left out too: it phones home to Coinbase analytics on every page load.
        { groupName: "Installed", wallets: [injectedWallet] },
        { groupName: "Popular", wallets: [rabbyWallet, walletConnectWallet] },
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
