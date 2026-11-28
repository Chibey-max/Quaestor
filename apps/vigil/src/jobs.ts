import { encodeFunctionData, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  walletClientFor,
  TxSender,
  getLogsChunked,
  quaestorVaultAbi,
  receiveWithAuthorizationTypes,
  tusd8Domain,
  reasonName,
  fmtUsd,
  REASON_MESSAGES,
  type Deployment,
} from "@quaestor/aevum";
import { decodeLogs, randomNonce, shopKeys } from "@quaestor/sdk";

const erc20 = [
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ name: "", type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
] as const;

const env = process.env;

/**
 * Refill job: keeps the no-wallet demo alive. Tops up the demo owner's vault balance (refill wallet sends tUSD8 to the
 * demo owner, the demo owner signs a gasless deposit, the refill wallet submits it) and the gas of every service key.
 */
export async function refillOnce(d: Deployment, client: PublicClient, log = console.log) {
  const refillKey = env.REFILL_PRIVATE_KEY as Hex | undefined;
  if (!refillKey) return;
  const refill = privateKeyToAccount(refillKey);
  const sender = new TxSender(client, walletClientFor(d, refill), refill);
  const minGas = parseEther(env.REFILL_MIN_GAS ?? "0.3");
  const topGas = parseEther(env.REFILL_GAS_AMOUNT ?? "1");

  const gasTargets: Address[] = [];
  for (const k of ["RELAYER_PRIVATE_KEY", "SCANNER_PRIVATE_KEY"] as const) {
    if (env[k]) gasTargets.push(privateKeyToAccount(env[k] as Hex).address);
  }
  if (env.SHOP_SEED_PRIVATE_KEY) gasTargets.push(...shopKeys(env.SHOP_SEED_PRIVATE_KEY as Hex).map((s) => s.address));
  for (const a of gasTargets) {
    const bal = await client.getBalance({ address: a });
    if (bal < minGas) {
      await sender.send({ to: a, data: "0x", value: topGas });
      log(`refill: sent gas to ${a}`);
    }
  }

  const ownerKey = env.DEMO_OWNER_PRIVATE_KEY as Hex | undefined;
  if (!ownerKey) return;
  const owner = privateKeyToAccount(ownerKey);
  const minVault = BigInt(env.DEMO_MIN_VAULT_UNITS ?? 1_000_000);
  const topVault = BigInt(env.DEMO_TOPUP_UNITS ?? 2_000_000);
  const vaultBal = await client.readContract({ address: d.vault, abi: quaestorVaultAbi, functionName: "balanceOf", args: [owner.address] });
  if (vaultBal >= minVault) return;
  const refillTokens = await client.readContract({ address: d.tusd8, abi: erc20, functionName: "balanceOf", args: [refill.address] });
  if (refillTokens < topVault) {
    log(`refill: refill wallet has only ${fmtUsd(refillTokens)}; claim the faucet`);
    return;
  }
  await sender.send({ to: d.tusd8, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [owner.address, topVault] }) });
  const nonce = randomNonce();
  const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const sig = await owner.signTypedData({
    domain: tusd8Domain(d.chainId, d.tusd8),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: { from: owner.address, to: d.vault, value: topVault, validAfter: 0n, validBefore, nonce },
  });
  const r = `0x${sig.slice(2, 66)}` as Hex;
  const s = `0x${sig.slice(66, 130)}` as Hex;
  const v = parseInt(sig.slice(130, 132), 16);
  await sender.write({
    address: d.vault,
    abi: quaestorVaultAbi as never,
    functionName: "depositWithAuthorization",
    args: [owner.address, topVault, 0n, validBefore, nonce, v, r, s],
  });
  log(`refill: deposited ${fmtUsd(topVault)} into the demo vault`);
}

/** Telegram alerts (stretch): approval requests, demotions, pauses and breaker trips, with a deep link. */
export function startNotifier(d: Deployment, client: PublicClient, log = console.log) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chat = env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  const app = env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  let last = 0n;
  const send = (text: string) =>
    fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    }).catch(() => undefined);
  const tick = async () => {
    const head = await client.getBlockNumber();
    if (last === 0n) last = head;
    if (head <= last) return;
    const logs = await getLogsChunked(client, { address: d.vault, events: quaestorVaultAbi.filter((x) => x.type === "event") as never, fromBlock: last + 1n, toBlock: head });
    last = head;
    for (const e of decodeLogs(logs)) {
      const a = e.args as Record<string, bigint | number | string>;
      if (e.name === "ApprovalRequested") await send(`Approval needed: agent session #${a.id} wants to pay ${fmtUsd(BigInt(a.amount!))} to ${a.to}. ${REASON_MESSAGES[reasonName(Number(a.reason))]}\n${app}/approvals`);
      if (e.name === "Demoted") await send(`Agent session #${a.id} demoted from tier ${a.from} to ${a.to}: ${REASON_MESSAGES[reasonName(Number(a.reason))]}\n${app}/agents/${a.id}`);
      if (e.name === "SessionPaused") await send(`Agent session #${a.id} paused after 3 strikes.\n${app}/agents/${a.id}`);
      if (e.name === "BreakerTripped") await send(`Circuit breaker tripped for ${a.owner}: every agent is paused.\n${app}/console`);
    }
  };
  setInterval(() => tick().catch((e) => log(`notifier: ${e}`)), 15_000);
  log("notifier: Telegram alerts on");
}

export function startJobs(d: Deployment, client: PublicClient) {
  if (env.REFILL_PRIVATE_KEY) {
    const run = () => refillOnce(d, client).catch((e) => console.error(`refill: ${e}`));
    void run();
    setInterval(run, Number(env.REFILL_INTERVAL_MS ?? 10 * 60_000));
  }
  startNotifier(d, client);
}
