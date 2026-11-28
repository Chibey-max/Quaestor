/**
 * Prepare a deployment for the demo (local anvil or Aevum):
 *   - fund gas for the relayer, scanner, shop keys and demo owner from the funder (REFILL_PRIVATE_KEY, or DEPLOYER_PRIVATE_KEY)
 *   - give the demo owner tUSD8 (mint on local mock; transfer from the funder on Aevum) and deposit it into the vault
 *   - set an outflow cap (vault circuit breaker) and create Scout's session (demo ladder, three shops + VigilCheckout)
 * Prints the env lines to add (DEMO_SESSION_ID).
 *
 *   pnpm setup:demo                     (reads .env)
 *   ENV_FILE=.env.local pnpm setup:demo
 */
import { readFileSync, existsSync } from "node:fs";
import { encodeFunctionData, parseEther, type Hex, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deploymentFromEnv, publicClientFor, walletClientFor, TxSender, fmtUsd, parseUsd } from "@quaestor/aevum";
import { ownerCalls, shopKeys, decodeLogs, createReader } from "@quaestor/sdk";

const envFile = process.env.ENV_FILE ?? ".env";
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#\n]*?)\s*(#.*)?$/);
    if (m && m[2] !== undefined && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2];
  }
}
const env = process.env;
const need = (k: string) => {
  if (!env[k]) throw new Error(`${k} is required`);
  return env[k] as Hex;
};

const erc20 = [
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ name: "", type: "bool" }] },
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
] as const;

async function main() {
  const d = deploymentFromEnv();
  const client = publicClientFor(d);
  const local = d.chainId === 31337;
  const funderAcct = privateKeyToAccount((env.REFILL_PRIVATE_KEY ?? need("DEPLOYER_PRIVATE_KEY")) as Hex);
  const funder = new TxSender(client, walletClientFor(d, funderAcct), funderAcct);
  const ownerAcct = privateKeyToAccount(need("DEMO_OWNER_PRIVATE_KEY"));
  const owner = new TxSender(client, walletClientFor(d, ownerAcct), ownerAcct);
  const agent = privateKeyToAccount(need("DEMO_AGENT_PRIVATE_KEY")).address;
  const shops = shopKeys(need("SHOP_SEED_PRIVATE_KEY"));
  const gas = parseEther(env.SETUP_GAS ?? (local ? "5" : "0.5"));

  const targets: [string, Address][] = [
    ["relayer", privateKeyToAccount(need("RELAYER_PRIVATE_KEY")).address],
    ["scanner", privateKeyToAccount(need("SCANNER_PRIVATE_KEY")).address],
    ["demo owner", ownerAcct.address],
    ...shops.map((s) => [`shop ${s.slug}`, s.address] as [string, Address]),
  ];
  for (const [label, a] of targets) {
    const bal = await client.getBalance({ address: a });
    if (bal < gas / 2n) {
      await funder.send({ to: a, data: "0x", value: gas });
      console.log(`gas → ${label} ${a}`);
    }
  }

  const deposit = parseUsd(env.SETUP_DEPOSIT ?? "3");
  const reader = createReader(client, d);
  const vaultBal = await reader.owner(ownerAcct.address);
  if (vaultBal.balance < deposit) {
    const have = await client.readContract({ address: d.tusd8, abi: erc20, functionName: "balanceOf", args: [ownerAcct.address] });
    if (have < deposit) {
      if (local) await funder.send({ to: d.tusd8, data: encodeFunctionData({ abi: erc20, functionName: "mint", args: [ownerAcct.address, deposit * 10n] }) });
      else await funder.send({ to: d.tusd8, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [ownerAcct.address, deposit - have] }) });
    }
    const c = ownerCalls(d);
    await owner.write(c.approveToken(deposit) as never);
    await owner.write(c.deposit(deposit) as never);
    console.log(`deposited ${fmtUsd(deposit)} into the vault for the demo owner`);
  }
  const cap = parseUsd(env.SETUP_OUTFLOW_CAP ?? "2");
  await owner.write(ownerCalls(d).setOutflowCap(cap) as never);

  const { receipt } = await owner.write(
    ownerCalls(d).createSession({
      agent,
      mode: "Earned",
      speed: "Demo",
      ceilingTier: 2,
      expiresAt: BigInt(Math.floor(Date.now() / 1000) + 30 * 86400),
      timelockThreshold: parseUsd("0.30"),
      timelockDelay: 120,
      payees: [...shops.map((s) => s.address), d.vigilCheckout],
    }) as never,
  );
  const id = decodeLogs(receipt.logs).find((e) => e.name === "SessionCreated")!.args.id as bigint;
  console.log(`\nScout's session: #${id} (agent ${agent})`);
  console.log(`shops: ${shops.map((s) => `${s.slug}=${s.address}`).join(" ")}`);
  console.log(`\nAdd to your env:\nDEMO_SESSION_ID=${id}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
