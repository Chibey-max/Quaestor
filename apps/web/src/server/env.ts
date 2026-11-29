import "server-only";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { deploymentFromEnv, publicClientFor, walletClientFor, TxSender, type Deployment } from "@quaestor/aevum";
import { createReader, shopKeys, type Reader, type ShopSlug } from "@quaestor/sdk";

/** Server-only singletons. Keys live only in server env; each has one job. */
let cache: {
  d: Deployment;
  client: ReturnType<typeof publicClientFor>;
  reader: Reader;
  relayer: TxSender | null;
  shops: Map<ShopSlug, TxSender>;
} | null = null;

export function server() {
  if (cache) return cache;
  const d = deploymentFromEnv();
  const client = publicClientFor(d);
  const mk = (k?: string) => {
    if (!k) return null;
    const acct = privateKeyToAccount(k as Hex);
    return new TxSender(client, walletClientFor(d, acct), acct);
  };
  const shops = new Map<ShopSlug, TxSender>();
  if (process.env.SHOP_SEED_PRIVATE_KEY) {
    for (const s of shopKeys(process.env.SHOP_SEED_PRIVATE_KEY as Hex)) shops.set(s.slug, mk(s.key)!);
  }
  cache = { d, client, reader: createReader(client, d), relayer: mk(process.env.RELAYER_PRIVATE_KEY), shops };
  return cache;
}

export function publicConfig() {
  const { d } = server();
  return {
    CHAIN_ID: String(d.chainId),
    AEVUM_RPC_URL: d.rpcUrl,
    EXPLORER_URL: d.explorerUrl,
    DEPLOY_BLOCK: d.deployBlock.toString(),
    TUSD8_ADDRESS: d.tusd8,
    VAULT_ADDRESS: d.vault,
    LENS_ADDRESS: d.lens,
    TREES_ADDRESS: d.trees ?? "",
    VIGIL_REGISTRY_ADDRESS: d.vigilRegistry,
    VIGIL_CHECKOUT_ADDRESS: d.vigilCheckout,
    REPORT_VAULT_ADDRESS: d.reportVault ?? "",
    VIGIL_API_URL: process.env.NEXT_PUBLIC_VIGIL_API_URL ?? process.env.VIGIL_API_URL ?? "",
    DEMO_OWNER_ADDRESS: process.env.DEMO_OWNER_PRIVATE_KEY ? privateKeyToAccount(process.env.DEMO_OWNER_PRIVATE_KEY as Hex).address : "",
    DEMO_SESSION_ID: process.env.DEMO_SESSION_ID ?? "",
    SHOPS: JSON.stringify([...server().shops.entries()].map(([slug, s]) => ({ slug, address: s.address }))),
    RELAYER: server().relayer ? "1" : "",
  };
}
