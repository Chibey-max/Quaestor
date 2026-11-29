/**
 * Browser test of the no-wallet live demo: press "Run the attack" and wait for the real run to finish.
 *   node apps/web/test/ui-demo.cjs [http://127.0.0.1:3000] [screenshot-dir]
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:3000";
const SHOTS = process.argv[3] || "";
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const pg = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  pg.on("pageerror", (e) => errors.push(e.message));
  await pg.goto(`${BASE}/demo`, { waitUntil: "networkidle" });
  await pg.waitForTimeout(2000);
  await pg.getByRole("button", { name: "Run the attack" }).click();
  const finished = await pg.getByRole("button", { name: "Run it again" }).waitFor({ timeout: 280000 }).then(() => true, () => false);
  await pg.waitForTimeout(1500);
  const links = await pg.locator('a[href^="http"]', { hasText: "Explorer · tx" }).count();
  const got = (await pg.getByText("Attacker received").locator("xpath=..").innerText()).replace(/\s+/g, " ");
  const err = await pg.locator('[role="status"]').count();
  if (SHOTS) await pg.screenshot({ path: `${SHOTS}/demo-live.png`, fullPage: true });
  const checks = [
    ["live run finished", finished],
    ["steps link to real transactions", links >= 5],
    ["attacker received 0.00", /0\.00/.test(got)],
    ["no error banner", err === 0],
    ["no uncaught page errors", errors.length === 0],
  ];
  for (const [n, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}  ${n}`);
  console.log(`tx links: ${links} · ${got}`);
  await b.close();
  process.exit(checks.every((c) => c[1]) ? 0 : 1);
})();
