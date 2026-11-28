import type { Address } from "viem";
import { TUSD8_ADDRESS } from "./chain.ts";

export interface Deployment {
  chainId: number;
  rpcUrl: string;
  explorerUrl: string;
  deployBlock: bigint;
  tusd8: Address;
  vault: Address;
  lens: Address;
  trees?: Address;
  vigilRegistry: Address;
  vigilCheckout: Address;
  reportVault?: Address;
}

type Env = Record<string, string | undefined>;

function addr(v: string | undefined, name: string): Address {
  if (!v || !/^0x[0-9a-fA-F]{40}$/.test(v)) throw new Error(`Missing or invalid ${name} in env`);
  return v as Address;
}

function optAddr(v: string | undefined): Address | undefined {
  return v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined;
}

/** Read the deployed addresses from env (see .env.example). Throws a clear error for anything missing. */
export function deploymentFromEnv(env: Env = process.env): Deployment {
  return {
    chainId: Number(env.CHAIN_ID ?? 44005),
    rpcUrl: env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info",
    explorerUrl: env.EXPLORER_URL ?? "https://explorer-test.qday.info",
    deployBlock: BigInt(env.DEPLOY_BLOCK || 0),
    tusd8: optAddr(env.TUSD8_ADDRESS) ?? TUSD8_ADDRESS,
    vault: addr(env.VAULT_ADDRESS, "VAULT_ADDRESS"),
    lens: addr(env.LENS_ADDRESS, "LENS_ADDRESS"),
    trees: optAddr(env.TREES_ADDRESS),
    vigilRegistry: addr(env.VIGIL_REGISTRY_ADDRESS, "VIGIL_REGISTRY_ADDRESS"),
    vigilCheckout: addr(env.VIGIL_CHECKOUT_ADDRESS, "VIGIL_CHECKOUT_ADDRESS"),
    reportVault: optAddr(env.REPORT_VAULT_ADDRESS),
  };
}

/** Same, from contracts/deployments/<chainId>.json written by Deploy.s.sol. */
export function deploymentFromJson(
  json: Record<string, unknown>,
  rpcUrl: string,
  explorerUrl = "https://explorer-test.qday.info",
): Deployment {
  const j = json as Record<string, string | number>;
  return {
    chainId: Number(j.chainId),
    rpcUrl,
    explorerUrl,
    deployBlock: BigInt(j.deployBlock ?? 0),
    tusd8: addr(String(j.tusd8), "tusd8"),
    vault: addr(String(j.vault), "vault"),
    lens: addr(String(j.lens), "lens"),
    trees: optAddr(String(j.trees ?? "")),
    vigilRegistry: addr(String(j.vigilRegistry), "vigilRegistry"),
    vigilCheckout: addr(String(j.vigilCheckout), "vigilCheckout"),
    reportVault: optAddr(String(j.reportVault ?? "")),
  };
}
