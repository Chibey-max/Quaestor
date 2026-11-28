import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { deploymentFromEnv, publicClientFor, type Deployment } from "@quaestor/aevum";
import { HttpRelayer, QuaestorAgent, VigilClient, createReader, type Submitter } from "@quaestor/sdk";

/**
 * Build an agent from env. Simplest setup is two values plus the session:
 *   QUAESTOR_APP_URL=https://your-app.vercel.app   (deployment, relayer and shops come from /api/config)
 *   QUAESTOR_AGENT_KEY=0x...  QUAESTOR_SESSION_ID=1
 * Or set every address yourself (see .env.example) and QUAESTOR_RELAYER_URL.
 */
export async function agentFromEnv(env = process.env, submitter?: Submitter) {
  const key = (env.QUAESTOR_AGENT_KEY ?? env.DEMO_AGENT_PRIVATE_KEY) as Hex | undefined;
  const sid = env.QUAESTOR_SESSION_ID ?? env.DEMO_SESSION_ID;
  if (!key) throw new Error("Set QUAESTOR_AGENT_KEY (the session key, never the owner key)");
  if (!sid) throw new Error("Set QUAESTOR_SESSION_ID");
  const app = env.QUAESTOR_APP_URL?.replace(/\/$/, "");
  let d: Deployment;
  if (app) {
    const j = (await (await fetch(`${app}/api/config`)).json()) as Record<string, string>;
    d = deploymentFromEnv({ ...env, ...j });
  } else {
    d = deploymentFromEnv(env);
  }
  const client = publicClientFor(d);
  const relayerUrl = env.QUAESTOR_RELAYER_URL ?? (app ? `${app}/api/relay` : undefined);
  const sub = submitter ?? (relayerUrl ? new HttpRelayer(relayerUrl) : undefined);
  if (!sub) throw new Error("Set QUAESTOR_APP_URL or QUAESTOR_RELAYER_URL");
  const agent = new QuaestorAgent({ deployment: d, client, account: privateKeyToAccount(key), sessionId: BigInt(sid), submitter: sub });
  const vigilUrl = env.VIGIL_API_URL;
  return {
    d,
    client,
    agent,
    reader: createReader(client, d),
    vigil: vigilUrl ? new VigilClient(vigilUrl) : undefined,
    shopBaseUrl: env.QUAESTOR_SHOP_URL ?? app ?? env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  };
}
