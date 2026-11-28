import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { verifySource } from "../src/verify.ts";

const root = join(__dirname, "../../..");
const hasAnvil = spawnSync("anvil", ["--version"]).status === 0;
const artifact = join(root, "contracts/out/ReportVault.sol/ReportVault.json");
const PORT = 8547;
let anvil: ChildProcess;

describe.skipIf(!hasAnvil)("source verification by recompiling", () => {
  let address: Hex;
  const client = createPublicClient({ chain: foundry, transport: http(`http://127.0.0.1:${PORT}`) });

  beforeAll(async () => {
    anvil = spawn("anvil", ["--hardfork", "shanghai", "--port", String(PORT), "--silent"]);
    await new Promise((r) => setTimeout(r, 1500));
    const acct = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
    const wallet = createWalletClient({ account: acct, chain: foundry, transport: http(`http://127.0.0.1:${PORT}`) });
    const j = JSON.parse(readFileSync(artifact, "utf8"));
    const hash = await wallet.deployContract({ abi: j.abi, bytecode: j.bytecode.object, args: ["0x5FbDB2315678afecb367f032d93F642f64180aa3", 7n] });
    address = (await client.waitForTransactionReceipt({ hash })).contractAddress!;
  }, 30_000);
  afterAll(() => anvil?.kill());

  const src = () => readFileSync(join(root, "contracts/src/demo/ReportVault.sol"), "utf8");

  it("matches the deployed code with the right settings", async () => {
    const v = await verifySource(client as never, { address, sources: { "src/demo/ReportVault.sol": src() }, contractName: "ReportVault", optimizer: { enabled: true, runs: 1 }, viaIR: true });
    expect(v.codehash).toMatch(/^0x/);
    expect(v.source).toContain("syncReserves");
  }, 120_000);

  it("rejects a tampered source", async () => {
    await expect(
      verifySource(client as never, { address, sources: { "a.sol": src().replace("syncReserves", "harmlessHelper") }, contractName: "ReportVault", optimizer: { enabled: true, runs: 1 }, viaIR: true }),
    ).rejects.toThrow(/doesn't match/);
  }, 120_000);

  it("rejects wrong settings", async () => {
    await expect(verifySource(client as never, { address, sources: { "a.sol": src() }, contractName: "ReportVault", optimizer: { enabled: true, runs: 200 }, viaIR: false })).rejects.toThrow(/doesn't match/);
  }, 120_000);
});
