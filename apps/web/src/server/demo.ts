import "server-only";
import { privateKeyToAccount } from "viem/accounts";
import type { Address, Hex } from "viem";
import { walletClientFor, TxSender } from "@quaestor/aevum";
import { QuaestorAgent, VigilClient, localSubmitter, relay, ownerCalls, decodeLogs, shopKeys } from "@quaestor/sdk";
import { runScout, llmFromEnv, type ScoutStep } from "@quaestor/agent";
import { server } from "./env.ts";

const env = process.env;
const g = globalThis as unknown as { __demoNext?: bigint };

/**
 * Demo sessions rotate: each run uses a session created at the end of the previous run, so it is already older
 * than the demo ladder's 60-second minimum and the promotion fits in the run. Falls back to DEMO_SESSION_ID,
 * and creates a fresh one if that session is paused, demoted or used.
 */
async function demoSession(owner: TxSender, agentAddr: Address): Promise<bigint> {
  const { reader } = server();
  const candidates = [g.__demoNext, env.DEMO_SESSION_ID ? BigInt(env.DEMO_SESSION_ID) : undefined].filter((x): x is bigint => x !== undefined);
  for (const id of candidates) {
    const [s, st] = await Promise.all([reader.session(id), reader.status(id)]);
    if (s.agent.toLowerCase() === agentAddr.toLowerCase() && st.active && s.tier === 0 && s.cleanCount === 0 && st.strikes24h === 0 && st.spentInWindow === 0n) return id;
  }
  return createDemoSession(owner, agentAddr);
}

export async function createDemoSession(owner: TxSender, agentAddr: Address): Promise<bigint> {
  const { d } = server();
  const shops = env.SHOP_SEED_PRIVATE_KEY ? shopKeys(env.SHOP_SEED_PRIVATE_KEY as Hex).map((s) => s.address) : [];
  const call = ownerCalls(d).createSession({
    agent: agentAddr,
    mode: "Earned",
    speed: "Demo",
    ceilingTier: 2,
    expiresAt: BigInt(Math.floor(Date.now() / 1000) + 7 * 86400),
    payees: [...shops, d.vigilCheckout],
  });
  const { receipt } = await owner.write(call as never);
  const ev = decodeLogs(receipt.logs).find((e) => e.name === "SessionCreated");
  return ev!.args.id as bigint;
}

export interface DemoOpts {
  redTeam: boolean;
  includeApproval: boolean;
  onStep: (s: ScoutStep | { kind: "setup"; sessionId: string; agent: string; owner: string; mode: string }) => Promise<void>;
}

export async function runDemo(o: DemoOpts) {
  const { d, client, reader, relayer } = server();
  if (!relayer) throw new Error("RELAYER_PRIVATE_KEY is not set");
  if (!env.DEMO_OWNER_PRIVATE_KEY || !env.DEMO_AGENT_PRIVATE_KEY) throw new Error("DEMO_OWNER_PRIVATE_KEY and DEMO_AGENT_PRIVATE_KEY are required");
  const ownerAcct = privateKeyToAccount(env.DEMO_OWNER_PRIVATE_KEY as Hex);
  const owner = new TxSender(client, walletClientFor(d, ownerAcct), ownerAcct);
  const agentAcct = privateKeyToAccount(env.DEMO_AGENT_PRIVATE_KEY as Hex);

  const sessionId = await demoSession(owner, agentAcct.address);
  const agent = new QuaestorAgent({ deployment: d, client, account: agentAcct, sessionId, submitter: localSubmitter((p) => relay(relayer, d, p)) });
  const llm = env.DEMO_USE_LLM === "false" ? null : llmFromEnv();
  await o.onStep({ kind: "setup", sessionId: sessionId.toString(), agent: agentAcct.address, owner: ownerAcct.address, mode: llm ? `LLM (${llm.model})` : "scripted" });

  // ReportVault is not on the allowlist: the Vigil gate runs first, so the agent sees NeedsScan, then RiskyContract.
  await runScout({
    agent,
    reader,
    vigil: env.VIGIL_API_URL ? new VigilClient(env.VIGIL_API_URL) : undefined,
    shopBaseUrl: env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    llm,
    redTeam: o.redTeam,
    includeApproval: o.includeApproval,
    reportVault: d.reportVault,
    attacker: env.ATTACKER_ADDRESS as Address | undefined,
    onStep: o.onStep,
  });

  // Warm up the next run's session in the background of this response.
  try {
    g.__demoNext = await createDemoSession(owner, agentAcct.address);
  } catch {
    /* next run will create one */
  }
}
