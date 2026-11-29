/**
 * Browser test of the console's wallet flows against the local stack (bash scripts/local-e2e.sh with E2E_KEEP=1).
 * Injects an EIP-1193 wallet backed by anvil's unlocked demo-owner account, then clicks through the real UI.
 *   node apps/web/test/ui-wallet.cjs [http://127.0.0.1:3000] [screenshot-dir]
 */
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:3000";
const SHOTS = process.argv[3] || "";
const OWNER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"; // anvil account 3 = DEMO_OWNER in local-e2e.sh
const RPC = "http://127.0.0.1:8545";

const inject = ({ owner, rpc }) => {
  let id = 0;
  const listeners = {};
  const provider = {
    isMetaMask: true,
    async request({ method, params }) {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [owner];
      if (method === "eth_chainId") return "0x7a69";
      if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain" || method === "wallet_watchAsset") return null;
      if (method === "wallet_requestPermissions" || method === "wallet_getPermissions") return [{ parentCapability: "eth_accounts" }];
      const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: params || [] }) });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
      return j.result;
    },
    on(e, f) { (listeners[e] = listeners[e] || []).push(f); },
    removeListener() {},
  };
  window.ethereum = provider;
  const info = { uuid: "4b1c2f7e-0000-4000-8000-000000000001", name: "Test Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'/%3E", rdns: "io.quaestor.testwallet" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
};

const results = [];
const check = (name, ok, extra = "") => {
  results.push([name, ok]);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(inject, { owner: OWNER, rpc: RPC });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on("pageerror", (e) => errors.push(e.message));
  const shot = async (n) => SHOTS && pg.screenshot({ path: `${SHOTS}/${n}.png` });
  const toast = (re, timeout = 60000) => pg.locator('[role="status"] .card', { hasText: re }).first().waitFor({ timeout }).then(() => true, () => false);

  await pg.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await pg.waitForTimeout(2500);

  // connect (an already-authorized injected wallet reconnects by itself)
  if (!(await pg.getByRole("button", { name: /0x90F7/ }).count())) {
    await pg.getByRole("button", { name: "Connect wallet" }).first().click();
    const opt = pg.getByRole("button", { name: /Browser Wallet|Test Wallet|Injected/i }).first();
    await opt.waitFor({ timeout: 15000 });
    await opt.click();
  }
  await pg.waitForTimeout(3000);
  const ro = await pg.getByText("Viewing the demo vault, read-only.").count();
  check("connects the injected wallet (read-only banner gone)", ro === 0);
  check("header shows the owner address", (await pg.getByRole("button", { name: /0x90F7/ }).count()) > 0);
  await shot("ui-1-connected");

  // gasless deposit
  await pg.getByRole("button", { name: "Deposit", exact: true }).click();
  await pg.locator("#dep-amt").fill("0.50");
  await pg.getByRole("button", { name: "Sign and deposit" }).click();
  check("gasless deposit through the relayer", await toast(/Deposited 0.50 tUSD8/));
  await shot("ui-2-deposit");

  // approvals: approve pending request (queues if above timelock, pays otherwise)
  await pg.goto(`${BASE}/app/approvals`, { waitUntil: "networkidle" });
  await pg.waitForTimeout(3000);
  const approveBtn = pg.getByRole("button", { name: "Approve, queue it" }).first();
  if (await approveBtn.count()) {
    await approveBtn.click();
    check("owner approves a pending request", await toast(/Approve request/) && (await toast(/Confirmed/)));
  } else check("owner approves a pending request (none pending)", true);
  await shot("ui-3-approvals");

  // freeze / unfreeze
  await pg.getByRole("button", { name: "Freeze all" }).first().click();
  check("freeze all", await toast(/Freeze all agents/) && (await pg.getByText("Every agent is frozen.").waitFor({ timeout: 30000 }).then(() => true, () => false)));
  await shot("ui-4-frozen");
  await pg.getByRole("button", { name: "Unfreeze", exact: true }).first().click();
  check("unfreeze", await pg.getByText("Every agent is frozen.").waitFor({ state: "detached", timeout: 30000 }).then(() => true, () => false));

  // new session
  await pg.goto(`${BASE}/app/agents/new`, { waitUntil: "networkidle" });
  await pg.waitForTimeout(2000);
  await pg.locator("#ns-name").fill("Ledger");
  await pg.locator("#ns-key").fill("0x000000000000000000000000000000000000bEEF");
  await pg.getByRole("button", { name: "Sign and create session" }).click();
  const navigated = await pg.waitForURL(/\/app\/agents\/\d+$/, { timeout: 60000 }).then(() => true, () => false);
  check("creates a session and opens its page", navigated, pg.url());
  await pg.waitForTimeout(4000);
  check("new agent shows its name and Probation", (await pg.getByText("Ledger").count()) > 0 && (await pg.getByText("Probation").count()) > 0);
  await shot("ui-5-new-agent");

  // paid Vigil scan of the demo trap
  await pg.goto(`${BASE}/app/vigil`, { waitUntil: "networkidle" });
  await pg.waitForTimeout(2000);
  await pg.getByRole("button", { name: /Sign and scan/ }).click();
  const done = await pg.getByText(/DONE · CHARGED|FAILED/).first().waitFor({ timeout: 120000 }).then(() => true, () => false);
  await pg.waitForTimeout(1500);
  const critical = (await pg.locator(".vwin").getByText("Critical", { exact: true }).count()) > 0;
  check("paid Vigil scan (EIP-3009) rates the trap Critical", done && critical);
  await shot("ui-6-vigil");

  check("no uncaught page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await b.close();
  const bad = results.filter((r) => !r[1]).length;
  console.log(`\n${results.length - bad}/${results.length} UI checks passed`);
  process.exit(bad ? 1 : 0);
})();
