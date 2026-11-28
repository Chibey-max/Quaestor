import { defineChain, type Chain } from "viem";
import { anvil } from "viem/chains";

/**
 * QDay Aevum testnet. Shanghai EVM, 1,000-block log limit, no reliable WebSockets, no explorer verification.
 * Chain parameters from the QDay wiki and the Aevum Starter Kit (MIT).
 */
export const aevum = defineChain({
  id: 44005,
  name: "QDay Aevum",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc-test.qday.info"] } },
  blockExplorers: { default: { name: "Aevum Explorer", url: "https://explorer-test.qday.info", apiUrl: "https://explorer-test.qday.info/api" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  testnet: true,
});

/** QDay mainnet (planned Q1 2027). Listed for the roadmap; nothing here targets it. */
export const AEVUM_MAINNET_CHAIN_ID = 44002;

export const TUSD8_ADDRESS = "0x456569838f1d43009A91ebA4263147Afd7233483" as const;
export const TUSD8_DECIMALS = 6;
/** EIP-712 domain of tUSD8 (EIP-2612 and EIP-3009). */
export const TUSD8_DOMAIN = { name: "tUSD8", version: "2" } as const;

/** wallet_addEthereumChain payload (EIP-3085). */
export const addAevumChainParams = {
  chainId: "0xabe5",
  chainName: "QDay Aevum",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: ["https://rpc-test.qday.info"],
  blockExplorerUrls: ["https://explorer-test.qday.info"],
} as const;

/** wallet_watchAsset payload (EIP-747). */
export const watchTusd8Params = {
  type: "ERC20",
  options: { address: TUSD8_ADDRESS, symbol: "tUSD8", decimals: TUSD8_DECIMALS },
} as const;

export function chainFor(chainId: number, rpcUrl?: string): Chain {
  const base = chainId === anvil.id ? anvil : aevum;
  if (!rpcUrl) return base;
  return { ...base, rpcUrls: { default: { http: [rpcUrl] } } } as Chain;
}

export function explorerTx(hash: string, explorer = "https://explorer-test.qday.info"): string {
  return `${explorer}/tx/${hash}`;
}

export function explorerAddress(addr: string, explorer = "https://explorer-test.qday.info"): string {
  return `${explorer}/address/${addr}`;
}
