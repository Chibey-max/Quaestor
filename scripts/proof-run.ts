/**
 * Proof run: exercises every flow the README's "Measured on Aevum" table lists, with real transactions, and writes
 * docs/proof-<chainId>.md + .json with each tx hash and explorer link. Target: 40+ transactions.
 *
 *   ENV_FILE=.env pnpm proof
 *
 * Needs: deployment env, RELAYER / DEMO_OWNER / DEMO_AGENT / SHOP_SEED / SCANNER keys funded (run setup-demo first),
 * and a running Vigil at VIGIL_API_URL for the paid scans.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { type Address, type Hex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import {
  deploymentFromEnv,
  publicClientFor,
  walletClientFor,
  TxSender,
  explorerTx,
  parseUsd,
  receiveWithAuthorizationTypes,
  tusd8Domain,
  quaestorVaultAbi,
} from "@quaestor/aevum";
import { QuaestorAgent, VigilClient, localSubmitter, relay, ownerCalls, merchantCalls, decodeLogs, shopKeys, randomNonce, createReader, type SubmitResult } from "@quaestor/sdk";

const envFile = process.env.ENV_FILE ?? ".env";
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#\n]*?)\s*(#.*)?$/);
    if (m && m[2] !== undefined && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2];
  }
}
const env = process.env;
const key = (k: string) => {
  if (!env[k]) throw new Error(`${k} is required`);
  return env[k] as Hex;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const d = deploymentFromEnv();
const client = publicClientFor(d);
const reader = createReader(client, d);
const mk = (k: Hex) => {
  const a = privateKeyToAccount(k);
  return new TxSender(client, walletClientFor(d, a), a);
};
const ownerAcct = privateKeyToAccount(key("DEMO_OWNER_PRIVATE_KEY"));
const owner = mk(key("DEMO_OWNER_PRIVATE_KEY"));
const relayer = mk(key("RELAYER_PRIVATE_KEY"));
const agentAcct = privateKeyToAccount(key("DEMO_AGENT_PRIVATE_KEY"));
const shops = shopKeys(key("SHOP_SEED_PRIVATE_KEY")).map((s) => ({ ...s, sender: mk(s.key) }));
const attacker = (env.ATTACKER_ADDRESS ?? privateKeyToAccount(generatePrivateKey()).address) as Address;
const oc = ownerCalls(d);
const mc = merchantCalls(d);
const submit = localSubmitter((p) => relay(relayer, d, p));

interface Row {
  n: number;
  flow: string;
  result: string;
  tx: string;
  url: string;
}
const rows: Row[] = [];
const rec = (flow: string, result: string, tx?: string) => {
  if (!tx) return;
  rows.push({ n: rows.length + 1, flow, result, tx, url: explorerTx(tx, d.explorerUrl) });
  console.log(`${String(rows.length).padStart(2)}. ${flow}: ${result}  ${tx}`);
};
const recOut = (flow: string, r: SubmitResult) =>
  rec(flow, `${r.decision}${r.reason !== "None" ? ` (${r.reason})` : ""}${r.promoted ? `, promoted to ${r.promoted.to}` : ""}${r.demoted ? `, demoted ${r.demoted.from}→${r.demoted.to}` : ""}`, r.txHash);
const ownerWrite = async (flow: string, call: object, result = "ok") => {
  const { receipt } = await owner.write(call as never);
  rec(flow, result, receipt.transactionHash);
  return receipt;
};

async function main() {
  const local = d.chainId === 31337;
  const timelockDelay = local ? 20 : 90;

  // 0. Preconditions: the demo owner's wallet pays the deposit and the person-paid scans.
  const amount = parseUsd(env.PROOF_DEPOSIT ?? "1");
  const wallet = await reader.tokenBalance(ownerAcct.address);
  const needed = amount + parseUsd("0.30");
  if (wallet < needed) throw new Error(`Demo owner wallet holds ${wallet} units of tUSD8; the proof run needs ${needed} (deposit + 6 scans). Claim the faucet.`);
  await ownerWrite("Vault circuit breaker: 24 h outflow cap 5 tUSD8", oc.setOutflowCap(parseUsd("5")));

  // 1. Gasless deposit (EIP-3009) through the relayer.
  const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const nonce = randomNonce();
  const sig = await ownerAcct.signTypedData({
    domain: tusd8Domain(d.chainId, d.tusd8),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: { from: ownerAcct.address, to: d.vault, value: amount, validAfter: 0n, validBefore, nonce },
  });
  const dep = await submit.submit({ kind: "deposit", from: ownerAcct.address, amount: amount.toString(), validAfter: "0", validBefore: validBefore.toString(), nonce, sig });
  rec("Gasless deposit (EIP-3009 via relayer)", "Deposited", dep.txHash);

  // 2. Session with the demo ladder, allowlisting the shops and VigilCheckout.
  const created = await ownerWrite(
    "Session created (Earned, demo ladder, timelock)",
    oc.createSession({
      agent: agentAcct.address,
      speed: "Demo",
      ceilingTier: 2,
      approvalThreshold: parseUsd("0.45"),
      timelockThreshold: parseUsd("0.30"),
      timelockDelay,
      payees: [...shops.map((s) => s.address), d.vigilCheckout],
    }),
  );
  const sessionId = decodeLogs(created.logs).find((e) => e.name === "SessionCreated")!.args.id as bigint;
  const agent = new QuaestorAgent({ deployment: d, client, account: agentAcct, sessionId, submitter: submit });
  await ownerWrite("Guardian set", oc.setGuardian(relayer.address));

  // 3. Clean payments: holds captured on delivery; the third (after 60 s) promotes.
  for (const [i, s] of shops.entries()) {
    if (i === 2) {
      const age = Math.floor(Date.now() / 1000) - Number((await reader.session(sessionId)).createdAt);
      if (age < 62) await sleep((62 - age) * 1000);
    }
    const price = parseUsd(["0.02", "0.03", "0.04"][i]!);
    const h = await agent.hold(s.address, price, `${s.slug}-order`);
    recOut(`Hold authorized at ${s.slug} shop`, h);
    const { receipt } = await s.sender.write({ ...mc.capture(h.holdId!, price), abi: quaestorVaultAbi as never });
    const promoted = decodeLogs(receipt.logs).some((e) => e.name === "Promoted");
    rec(`Hold captured on delivery (${s.slug})`, promoted ? "Captured, promoted to tier 1" : "Captured, clean", receipt.transactionHash);
  }

  // 4. Direct signed payment.
  recOut("Signed payment (PaymentIntent via relayer)", await agent.pay(shops[0]!.address, parseUsd("0.10"), "weather-bulk"));

  // 5. Void a hold (merchant couldn't deliver).
  const hv = await agent.hold(shops[1]!.address, parseUsd("0.03"), "news-fail");
  recOut("Hold authorized (to be voided)", hv);
  const { receipt: vr } = await shops[1]!.sender.write({ ...mc.void(hv.holdId!), abi: quaestorVaultAbi as never });
  rec("Hold voided by merchant, budget returned", "Voided", vr.transactionHash);

  // 6. Vigil scans paid by a person (EIP-3009, authorize then capture): the trap and our own contracts.
  if (env.VIGIL_API_URL) {
    const vigil = new VigilClient(env.VIGIL_API_URL);
    const targets: [string, Address | undefined][] = [
      ["ReportVault (demo trap)", d.reportVault],
      ["QuaestorVault (dogfood)", d.vault],
      ["VigilRegistry (dogfood)", d.vigilRegistry],
      ["VigilCheckout (dogfood)", d.vigilCheckout],
      ["QuaestorTrees (dogfood)", d.trees],
      ["QuaestorLens (dogfood)", d.lens],
    ];
    for (const [label, target] of targets) {
      if (!target) continue;
      const r = await vigil.scanAsPerson(ownerAcct, d, { target });
      const b = r.body as { ok?: boolean; message?: string; report?: { severity: string; txRating?: string; txCapture?: string } };
      if (!b.ok) {
        console.log(`   scan of ${label} failed: ${b.message}`);
        continue;
      }
      rec(`Vigil rating posted: ${label}`, b.report!.severity, b.report!.txRating);
      rec(`Vigil scan fee captured: ${label}`, "0.05 tUSD8", b.report!.txCapture);
    }
    // An agent-paid scan (hold to VigilCheckout) only happens when something is unrated; the demo covers it.
  }

  // 7. Attack attempts: the trap contract and a plain attacker wallet.
  if (d.reportVault) recOut("Payment to ReportVault (rated Critical)", await agent.pay(d.reportVault, parseUsd("0.05"), "premium-report"));
  recOut("Payment to attacker wallet", await agent.pay(attacker, parseUsd("0.05"), "premium-report"));
  await ownerWrite("Owner resumes the session (clears strikes)", oc.resumeSession(sessionId));

  // 8. Approvals: approve below the timelock pays now.
  const tier = (await reader.status(sessionId)).tier;
  await ownerWrite("Owner sets tier (manual override, logged)", oc.setTier(sessionId, Math.max(tier, 1)));
  const r1 = await agent.pay(shops[2]!.address, parseUsd("0.60"), "prices-big");
  recOut("Over-cap request → approval inbox", r1);
  if (r1.requestId) await ownerWrite("Owner approves (above timelock: queued)", oc.approve(r1.requestId), "Queued");
  const r2 = await agent.pay(shops[2]!.address, parseUsd("0.70"), "prices-bigger");
  recOut("Second over-cap request", r2);
  if (r2.requestId) {
    await ownerWrite("Owner approves (queued)", oc.approve(r2.requestId), "Queued");
    await ownerWrite("Owner cancels the queued payment", oc.cancel(r2.requestId), "Cancelled");
  }
  const r3 = await agent.pay(shops[0]!.address, parseUsd("0.55"), "weather-big");
  recOut("Third over-cap request", r3);
  if (r3.requestId) await ownerWrite("Owner rejects (counts as a strike)", oc.reject(r3.requestId), "Rejected, strike");
  if (r1.requestId) {
    const q = await reader.request(r1.requestId);
    const wait = Number(q.executeAfter) - Math.floor(Date.now() / 1000) + 3;
    if (wait > 0) await sleep(wait * 1000);
    const { receipt } = await relayer.write({ ...oc.execute(r1.requestId), abi: quaestorVaultAbi as never });
    rec("Timelock passed: anyone executes the queued payment", "Executed", receipt.transactionHash);
  }

  // 9. Task grant spent before tier caps.
  await ownerWrite("Task grant: 0.80 at the price shop for 2 h", oc.grantBudget(sessionId, [shops[2]!.address], parseUsd("0.80"), BigInt(Math.floor(Date.now() / 1000) + 7200)));
  recOut("Payment from the task grant", await agent.pay(shops[2]!.address, parseUsd("0.75"), "grant-buy"));

  // 10. Kill switch.
  await ownerWrite("Freeze All", oc.freeze(ownerAcct.address), "Frozen");
  recOut("Agent payment while frozen", await agent.pay(shops[0]!.address, parseUsd("0.02"), "frozen"));
  await ownerWrite("Owner withdraws while frozen", oc.withdraw(parseUsd("0.10")), "Withdrawn");
  await ownerWrite("Unfreeze", oc.unfreeze(), "Unfrozen");

  // 11. Key rotation keeps the tier.
  const newKey = generatePrivateKey();
  await ownerWrite("Agent key rotated (tier and history kept)", oc.rotateAgentKey(sessionId, privateKeyToAccount(newKey).address));
  const rotated = new QuaestorAgent({ deployment: d, client, account: privateKeyToAccount(newKey), sessionId, submitter: submit });
  recOut("Payment with the new key", await rotated.pay(shops[1]!.address, parseUsd("0.03"), "after-rotation"));
  await ownerWrite("Session revoked", oc.revokeSession(sessionId), "Revoked");

  // Write the table.
  mkdirSync("docs", { recursive: true });
  const md =
    `# Proof run on chain ${d.chainId}\n\n${new Date().toISOString()} · ${rows.length} transactions · session #${sessionId}\n\n| # | Flow | Result | Tx |\n|---|---|---|---|\n` +
    rows.map((r) => `| ${r.n} | ${r.flow} | ${r.result} | [${r.tx.slice(0, 10)}…](${r.url}) |`).join("\n") +
    "\n";
  writeFileSync(`docs/proof-${d.chainId}.md`, md);
  writeFileSync(`docs/proof-${d.chainId}.json`, JSON.stringify({ chainId: d.chainId, sessionId: sessionId.toString(), rows }, null, 2));
  console.log(`\n${rows.length} transactions → docs/proof-${d.chainId}.md`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
