"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAccount, useDisconnect, usePublicClient, useSwitchChain } from "wagmi";
import { getAccount, getWalletClient } from "wagmi/actions";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { isAddress, type Address, type Hex } from "viem";
import { receiveWithAuthorizationTypes, tusd8Domain, revertName, ERROR_MESSAGES, parseUsd, MODES } from "@quaestor/aevum";
import { ownerCalls, randomNonce, decodeLogs, type Call } from "@quaestor/sdk";
import { AppView } from "./Views";
import { appChain, wagmiConfig } from "@/lib/wagmi";
import { FormModal, Toasts, WalletMenu, type AskSpec, type Toast } from "./Overlays";
import MobileNav from "./MobileNav";
import { claimNextColor } from "@/lib/agentColors";

const POLL_MS = 6000;
const LS = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};

async function getJson(url: string) {
  const r = await fetch(url, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message ?? `Request failed (${r.status})`);
  return j;
}

/** "/app/agents/3" -> { page: "agent", id: "3" } */
function routeOf(path: string): { page: string; id?: string } {
  const p = path.replace(/^\/app\/?/, "").split("/").filter(Boolean);
  if (!p.length) return { page: "overview" };
  if (p[0] === "agents" && p[1]) return p[1] === "new" ? { page: "newsession" } : { page: "agent", id: p[1] };
  if (p[0] === "report") return { page: "report", id: p[1] };
  const known = ["overview", "agents", "approvals", "holds", "activity", "vigil", "allowlist", "trees", "settings", "developers", "connect"];
  return known.includes(p[0]!) ? { page: p[0]! } : { page: "notfound" };
}

function urlOf(page: string, id?: string): string {
  if (page === "overview") return "/app";
  if (page === "agent") return `/app/agents/${id ?? ""}`;
  if (page === "newsession") return "/app/agents/new";
  if (page === "report") return id ? `/app/report/${id}` : "/app/report";
  return `/app/${page}`;
}

export default function AppContainer() {
  const pathname = usePathname() ?? "/app";
  const router = useRouter();
  const route = routeOf(pathname);
  // The connection's own chain: useChainId() only reports configured chains, so a wallet left on
  // another network would look "right" and every action would fail with no wallet client.
  const { address, isConnected, chainId, connector, status: walletStatus } = useAccount();
  const { disconnect } = useDisconnect();
  const [walletMenu, setWalletMenu] = useState(false);
  const publicClient = usePublicClient();
  const { switchChainAsync } = useSwitchChain();
  const { openConnectModal } = useConnectModal();

  const [config, setConfig] = useState<Record<string, string> | null>(null);
  const [data, setData] = useState<Record<string, any>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<(AskSpec & { resolve: (v: Record<string, string> | null) => void }) | null>(null);
  const [scan, setScan] = useState<Record<string, any> | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [prefs, setPrefs] = useState<Record<string, any>>({});
  const tick = useRef(0);

  useEffect(() => {
    setNames(LS.get("q.names", {}));
    setLabels(LS.get("q.labels", {}));
    setPrefs(LS.get("q.prefs", {}));
    getJson("/api/config").then(setConfig).catch(() => setConfig({}));
  }, []);

  const owner = (address ?? config?.DEMO_OWNER_ADDRESS ?? "") as Address | "";
  const readOnly = !address;
  const vigilUrl = config?.VIGIL_API_URL || "";

  // ---- toasts --------------------------------------------------------------------------------
  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((x) => [...x.filter((y) => !(t.key && y.key === t.key)), { ...t, id }]);
    if (t.kind !== "pending") setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 7000);
    return id;
  }, []);

  // ---- polling ---------------------------------------------------------------------------------
  const refresh = useCallback(async () => {
    if (!config) return;
    const n = ++tick.current;
    const out: Record<string, any> = {};
    const tasks: Promise<void>[] = [];
    const add = (k: string, p: Promise<any>) => tasks.push(p.then((v) => void (out[k] = v)).catch((e) => void (out[k + "Error"] = String(e.message ?? e))));
    if (owner) {
      add("owner", getJson(`/api/owner/${owner}`));
      add("activity", getJson(`/api/activity?owner=${owner}&limit=200`));
      add("requests", getJson(`/api/requests?owner=${owner}`));
      add("holds", getJson(`/api/holds?owner=${owner}`));
      add("payees", getJson(`/api/payees?owner=${owner}`));
      add("trees", getJson(`/api/trees?owner=${owner}`));
    }
    if (route.page === "agent" && route.id) add("agent", getJson(`/api/agent/${route.id}`));
    if (vigilUrl && ["vigil", "report", "overview"].includes(route.page)) {
      add("registry", getJson(`${vigilUrl}/v1/registry`));
      if (route.page === "report" && route.id) add("report", getJson(`${vigilUrl}/v1/reports/${route.id}`));
    }
    await Promise.all(tasks);
    if (n === tick.current) setData((d) => ({ ...d, ...out, loaded: true, at: Date.now() }));
  }, [config, owner, route.page, route.id, vigilUrl]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  // ---- wallet helpers ----------------------------------------------------------------------------
  const needWallet = useCallback(async () => {
    // Right after a reload the wallet is still reconnecting: wait for it instead of failing.
    let acc = getAccount(wagmiConfig);
    for (let i = 0; i < 40 && (acc.status === "reconnecting" || acc.status === "connecting"); i++) {
      await new Promise((r) => setTimeout(r, 250));
      acc = getAccount(wagmiConfig);
    }
    if (acc.status !== "connected" || !acc.address) {
      openConnectModal?.();
      throw new Error("Connect a wallet first.");
    }
    if (acc.chainId !== appChain.id) {
      try {
        // Adds Aevum to the wallet first if it doesn't know the chain yet.
        await switchChainAsync({ chainId: appChain.id });
      } catch {
        throw new Error(`Switch your wallet to ${appChain.name} (chain ${appChain.id}), then try again.`);
      }
    }
    try {
      return await getWalletClient(wagmiConfig, { chainId: appChain.id, account: acc.address, connector: acc.connector });
    } catch {
      throw new Error("Your wallet didn't respond. Unlock it and try again.");
    }
  }, [switchChainAsync, openConnectModal]);

  const explorer = config?.EXPLORER_URL || "https://explorer-test.qday.info";

  /** Simulate, send as a legacy tx, wait, toast with the explorer link, refresh. Errors become plain sentences. */
  const send = useCallback(
    async (call: Call, label: string) => {
      const wc = await needWallet();
      const key = Math.random().toString(36);
      try {
        await publicClient!.simulateContract({ ...(call as any), account: address });
        toast({ key, kind: "pending", title: label, body: "Check your wallet: it should show the same values." });
        const hash = await wc.writeContract({ ...(call as any), account: address, chain: appChain, type: "legacy" });
        toast({ key, kind: "pending", title: label, body: "Submitted. Waiting for Aevum to confirm…", href: `${explorer}/tx/${hash}` });
        const rc = await publicClient!.waitForTransactionReceipt({ hash, timeout: 120_000 });
        if (rc.status !== "success") throw new Error("The transaction reverted on-chain.");
        toast({ key, kind: "ok", title: label, body: "Confirmed.", href: `${explorer}/tx/${hash}` });
        void refresh();
        return rc;
      } catch (e: any) {
        const name = revertName(e);
        const msg = name ? (ERROR_MESSAGES[name] ?? name) : /rejected|denied/i.test(String(e?.message)) ? "You rejected the request in your wallet." : String(e?.shortMessage ?? e?.message ?? e).split("\n")[0];
        toast({ key, kind: "err", title: label, body: msg });
        throw e;
      }
    },
    [needWallet, publicClient, address, toast, explorer, refresh],
  );

  const askUser = useCallback((spec: AskSpec) => new Promise<Record<string, string> | null>((resolve) => setAsk({ ...spec, resolve })), []);

  const d = useMemo(() => {
    if (!config?.VAULT_ADDRESS) return null;
    return {
      chainId: appChain.id,
      rpcUrl: "",
      explorerUrl: explorer,
      deployBlock: 0n,
      tusd8: config.TUSD8_ADDRESS as Address,
      vault: config.VAULT_ADDRESS as Address,
      lens: config.LENS_ADDRESS as Address,
      trees: (config.TREES_ADDRESS || undefined) as Address | undefined,
      vigilRegistry: config.VIGIL_REGISTRY_ADDRESS as Address,
      vigilCheckout: config.VIGIL_CHECKOUT_ADDRESS as Address,
      reportVault: (config.REPORT_VAULT_ADDRESS || undefined) as Address | undefined,
    };
  }, [config, explorer]);

  const oc = useMemo(() => (d ? ownerCalls(d) : null), [d]);

  const saveNames = (n: Record<string, string>) => {
    setNames(n);
    LS.set("q.names", n);
  };
  const saveLabels = (n: Record<string, string>) => {
    setLabels(n);
    LS.set("q.labels", n);
  };
  const savePrefs = (n: Record<string, any>) => {
    setPrefs(n);
    LS.set("q.prefs", n);
  };

  // ---- actions -----------------------------------------------------------------------------------
  const actions = useMemo(() => {
    const guard = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch {
        /* already toasted */
      }
    };
    const amount = (s: string) => {
      const v = String(s ?? "").replace(/tUSD8|,/gi, "").trim();
      if (!/^\d+(\.\d{1,6})?$/.test(v) || Number(v) <= 0) throw new Error("Enter an amount like 1.50");
      return parseUsd(v);
    };
    const fail = (title: string, e: unknown) => toast({ kind: "err", title, body: String((e as Error).message ?? e) });

    return {
      navigate: (page: string, id?: string) => router.push(urlOf(page, id)),
      switchNetwork: () => switchChainAsync({ chainId: appChain.id }).catch(() => toast({ kind: "err", title: "Switch network", body: `Add ${appChain.name} (chain ${appChain.id}) to your wallet, then try again.` })),
      connect: () => (isConnected ? setWalletMenu((x) => !x) : openConnectModal?.()),
      walletMenu: () => (isConnected ? setWalletMenu((x) => !x) : openConnectModal?.()),
      ask: askUser,
      toast,
      refresh,

      deposit: (amt: string, method: "gasless" | "pull") =>
        guard(async () => {
          if (!oc || !d) throw new Error("Not deployed yet");
          let value: bigint;
          try {
            value = amount(amt);
          } catch (e) {
            fail("Deposit", e);
            throw e;
          }
          if (method === "pull") {
            await send(oc.approveToken(value), "Approve tUSD8");
            await send(oc.deposit(value), `Deposit ${amt} tUSD8`);
            return;
          }
          const wc = await needWallet();
          const nonce = randomNonce();
          const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600);
          const key = Math.random().toString(36);
          try {
            toast({ key, kind: "pending", title: "Gasless deposit", body: "Sign the authorization in your wallet. Nothing moves until the relayer submits it." });
            const sig = await wc.signTypedData({
              account: address!,
              domain: tusd8Domain(appChain.id, d.tusd8),
              types: receiveWithAuthorizationTypes,
              primaryType: "ReceiveWithAuthorization",
              message: { from: address!, to: d.vault, value, validAfter: 0n, validBefore, nonce },
            });
            toast({ key, kind: "pending", title: "Gasless deposit", body: "The relayer is submitting it and paying the gas…" });
            const r = await fetch("/api/relay", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ kind: "deposit", from: address, amount: value.toString(), validAfter: "0", validBefore: validBefore.toString(), nonce, sig }),
            });
            const j = await r.json();
            if (!r.ok) throw new Error(j.message ?? "The relayer refused the deposit.");
            toast({ key, kind: "ok", title: `Deposited ${amt} tUSD8`, body: "Gasless: the relayer paid the gas.", href: `${explorer}/tx/${j.txHash}` });
            void refresh();
          } catch (e: any) {
            toast({ key, kind: "err", title: "Gasless deposit", body: /rejected|denied/i.test(String(e?.message)) ? "You rejected the signature." : String(e?.message ?? e).split("\n")[0] });
          }
        }),
      withdraw: (amt: string) =>
        guard(async () => {
          if (!oc) return;
          let value: bigint;
          try {
            value = amount(amt);
          } catch (e) {
            fail("Withdraw", e);
            throw e;
          }
          await send(oc.withdraw(value), `Withdraw ${amt} tUSD8`);
        }),
      freeze: (on: boolean) => guard(async () => oc && address && (await send(on ? oc.freeze(address) : oc.unfreeze(), on ? "Freeze all agents" : "Unfreeze"))),
      resetBreaker: () => guard(async () => oc && (await send(oc.resetBreaker(), "Reset the circuit breaker"))),

      createSession: (f: Record<string, any>) =>
        guard(async () => {
          if (!oc) return;
          try {
            if (!isAddress(f.agent ?? "")) throw new Error("The session key must be an 0x address.");
            if (address && f.agent.toLowerCase() === address.toLowerCase()) throw new Error("Use a separate key for the agent, never your owner key.");
          } catch (e) {
            fail("New session", e);
            throw e;
          }
          const mode = f.mode === "fixed" ? "Fixed" : f.mode === "once" ? "OneTime" : "Earned";
          const mins = Number(String(f.expiresMin ?? "").replace(/[^\d]/g, "")) || 0;
          const call = oc.createSession({
            agent: f.agent as Address,
            mode,
            speed: f.speed ?? "Standard",
            startTier: Number(f.startTier ?? 0),
            ceilingTier: Number(f.ceilingTier ?? 2),
            expiresAt: mode === "OneTime" ? BigInt(Math.floor(Date.now() / 1000) + (mins || 30) * 60) : 0n,
            approvalThreshold: prefs.approvalThreshold ? parseUsd(prefs.approvalThreshold) : 0n,
            timelockThreshold: prefs.timelockThreshold ? parseUsd(prefs.timelockThreshold) : 0n,
            timelockDelay: Number(prefs.timelockDelay ?? 0),
            fixedPerTxCap: mode === "Earned" ? 0n : parseUsd(f.perTx || "0.50"),
            fixedWindowCap: mode === "Earned" ? 0n : parseUsd(f.perDay || f.perTx || "2.00"),
            maxUses: mode === "OneTime" ? Number(f.maxUses || 1) : 0,
            payees: (f.payees ?? []) as Address[],
          });
          const rc = await send(call, `Create session for ${f.name || "agent"}`);
          const ev = decodeLogs(rc.logs).find((e) => e.name === "SessionCreated");
          const id = ev ? String(ev.args.id) : undefined;
          if (id) {
            saveNames({ ...names, [id]: f.name || `Agent ${id}` });
            claimNextColor(id);
            router.push(urlOf("agent", id));
          }
        }),
      revoke: (id: string) =>
        guard(async () => {
          const ok = await askUser({ title: "Revoke this session?", body: "The agent can never pay again with it. Its history stays on-chain.", fields: [], confirm: "Revoke session", danger: true });
          if (ok && oc) await send(oc.revokeSession(BigInt(id)), "Revoke session");
        }),
      resume: (id: string) => guard(async () => oc && (await send(oc.resumeSession(BigInt(id)), "Resume session"))),
      rotateKey: (id: string) =>
        guard(async () => {
          const v = await askUser({ title: "Rotate the agent key", body: "The old key stops working at once. Tier and history stay.", fields: [{ name: "agent", label: "New session key", placeholder: "0x…" }], confirm: "Rotate key" });
          if (!v || !oc) return;
          if (!isAddress(v.agent ?? "")) return void fail("Rotate key", new Error("That isn't an address."));
          await send(oc.rotateAgentKey(BigInt(id), v.agent as Address), "Rotate agent key");
        }),
      setTier: (id: string, ceiling: number) =>
        guard(async () => {
          const v = await askUser({ title: "Manual override", body: `Set the tier by hand (0 to ${ceiling}). It's logged on-chain.`, fields: [{ name: "tier", label: "Tier", placeholder: "1" }], confirm: "Set tier" });
          if (!v || !oc) return;
          await send(oc.setTier(BigInt(id), Number(v.tier)), `Set tier to T${v.tier}`);
        }),
      grant: (id: string, defaults: string[]) =>
        guard(async () => {
          const v = await askUser({
            title: "Add a task grant",
            body: "A one-off budget at specific payees, spent before tier caps. It expires on its own.",
            fields: [
              { name: "amount", label: "Amount (tUSD8)", placeholder: "1.00" },
              { name: "payees", label: "Payees (comma-separated addresses)", placeholder: "0x…, 0x…", value: defaults.join(", ") },
              { name: "hours", label: "Hours", placeholder: "2", value: "2" },
            ],
            confirm: "Sign grant",
          });
          if (!v || !oc) return;
          const payees = (v.payees ?? "").split(/[\s,]+/).filter(Boolean);
          if (!payees.every((p) => isAddress(p))) return void fail("Task grant", new Error("Every payee must be an 0x address."));
          await send(oc.grantBudget(BigInt(id), payees as Address[], amount(v.amount ?? ""), BigInt(Math.floor(Date.now() / 1000) + Number(v.hours || 2) * 3600)), "Task grant");
        }),
      rename: (id: string, current: string) =>
        guard(async () => {
          const v = await askUser({ title: "Name this agent", body: "Names are saved in this browser only.", fields: [{ name: "name", label: "Name", value: current }], confirm: "Save" });
          if (v?.name) saveNames({ ...names, [id]: v.name });
        }),

      approve: (id: string) => guard(async () => oc && (await send(oc.approve(BigInt(id)), "Approve request"))),
      reject: (id: string) => guard(async () => oc && (await send(oc.reject(BigInt(id)), "Reject request (strike)"))),
      cancel: (id: string) => guard(async () => oc && (await send(oc.cancel(BigInt(id)), "Cancel queued payment"))),
      execute: (id: string) => guard(async () => oc && (await send(oc.execute(BigInt(id)), "Execute queued payment"))),
      voidHold: (id: string) => guard(async () => oc && (await send(oc.voidHold(BigInt(id)), "Void hold"))),

      addPayee: (addr: string, label: string, sessions: string[]) =>
        guard(async () => {
          if (!oc) return;
          if (!isAddress(addr)) return void fail("Add payee", new Error("That isn't an 0x address."));
          if (!sessions.length) return void fail("Add payee", new Error("Create a session first."));
          if (label) saveLabels({ ...labels, [addr.toLowerCase()]: label });
          for (const s of sessions) await send(oc.setPayees(BigInt(s), [addr as Address], true), `Allow ${label || addr.slice(0, 8)} for session #${s}`);
        }),
      removePayee: (addr: string, sessions: string[]) =>
        guard(async () => {
          if (!oc) return;
          for (const s of sessions) await send(oc.setPayees(BigInt(s), [addr as Address], false), `Remove payee from session #${s}`);
        }),

      saveSettings: (f: Record<string, string>) =>
        guard(async () => {
          if (!oc) return;
          const next = { ...prefs, approvalThreshold: f.approvalThreshold, timelockThreshold: f.timelockThreshold, timelockDelay: f.timelockDelay };
          savePrefs(next);
          if (f.cap) await send(oc.setOutflowCap(amount(f.cap)), "Set 24 h outflow cap");
          if (f.guardian && isAddress(f.guardian)) await send(oc.setGuardian(f.guardian as Address), "Set guardian");
          toast({ kind: "ok", title: "Settings saved", body: "Approval threshold and timelock apply to new sessions." });
        }),
      setLadder: (rows: { perTxCap: string; windowCap: string; promoteAfter: number; minAge: number }[]) =>
        guard(async () => {
          if (!oc) return;
          await send(oc.setLadder(rows.map((r) => ({ perTxCap: amount(r.perTxCap), windowCap: amount(r.windowCap), promoteAfter: r.promoteAfter, minAge: r.minAge }))), "Save custom ladder");
        }),
      savePrefs: (p: Record<string, any>) => savePrefs({ ...prefs, ...p }),

      revokeTree: (sessionId: string) =>
        guard(async () => {
          const ok = await askUser({ title: "Revoke the whole tree?", body: "Revoking the manager's vault session stops it and every sub-agent at once.", fields: [], confirm: "Revoke tree", danger: true });
          if (ok && oc) await send(oc.revokeSession(BigInt(sessionId)), "Revoke budget tree");
        }),

      /** Vigil scan paid by your signature (EIP-3009, authorize then capture), with live stages. */
      scan: async (input: { target?: string; source?: string; match?: boolean; contractName?: string; runs?: number }) => {
        if (!vigilUrl) return void toast({ kind: "err", title: "Vigil", body: "VIGIL_API_URL isn't configured." });
        if (!d) return;
        let wc;
        try {
          wc = await needWallet();
        } catch (e) {
          return void fail("Vigil scan", e);
        }
        const set = (p: Record<string, any>) => setScan((s) => ({ ...(s ?? {}), ...p }));
        setScan({ open: true, stage: "quote", status: "running", input });
        try {
          let body: Record<string, string> = {};
          if (input.source) {
            const name = input.contractName || /contract\s+([A-Za-z_]\w*)/.exec(input.source)?.[1] || "Contract";
            if (input.target && input.match) {
              set({ stage: "verify" });
              const v = await fetch(`${vigilUrl}/v1/sources`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ address: input.target, sources: { [`${name}.sol`]: input.source }, contractName: name, optimizer: { enabled: true, runs: input.runs ?? 200 }, evmVersion: "shanghai" }),
              });
              const vj = await v.json().catch(() => ({}));
              set({ verified: v.ok, verifyMsg: v.ok ? "Bytecode matched." : vj.message });
              body = v.ok ? { target: input.target } : { source: input.source, boundTo: input.target };
            } else body = input.target ? { source: input.source, boundTo: input.target } : { source: input.source };
          } else {
            if (!isAddress(input.target ?? "")) throw new Error("Enter a contract address.");
            body = { target: input.target! };
          }
          const q = await fetch(`${vigilUrl}/v1/scan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
          const quote = await q.json();
          if (q.status !== 402) throw new Error(quote.message ?? `Vigil answered ${q.status}`);
          const offer = quote.accepts.find((a: any) => a.scheme === "eip3009-authorize-capture");
          set({ stage: "sign", scanId: quote.scanId });
          const validBefore = BigInt(Math.floor(Date.now() / 1000) + offer.maxTimeoutSeconds);
          const authorization = { from: address!, to: offer.payTo as Address, value: BigInt(offer.amount), validAfter: 0n, validBefore, nonce: offer.extra.nonce as Hex };
          const signature = await wc.signTypedData({ account: address!, domain: tusd8Domain(appChain.id, d.tusd8), types: receiveWithAuthorizationTypes, primaryType: "ReceiveWithAuthorization", message: authorization });
          const payment = btoa(JSON.stringify({ scheme: "eip3009-authorize-capture", scanId: quote.scanId, authorization: { ...authorization, value: offer.amount, validAfter: "0", validBefore: validBefore.toString() }, signature }));
          set({ stage: "fetch" });
          const es = new EventSource(`${vigilUrl}/v1/scans/${quote.scanId}/events`);
          es.addEventListener("scan", (ev) => {
            const r = JSON.parse((ev as MessageEvent).data);
            set({ stage: r.stage ?? r.status });
            if (r.status === "done" || r.status === "failed") es.close();
          });
          const res = await fetch(`${vigilUrl}/v1/scan`, { method: "POST", headers: { "content-type": "application/json", "PAYMENT-SIGNATURE": payment }, body: JSON.stringify(body) });
          const out = await res.json();
          es.close();
          if (!out.ok) {
            set({ status: "failed", stage: "failed", error: out.message ?? out.error ?? "Scan failed", report: out.report });
            return;
          }
          set({ status: "done", stage: "done", report: out.report, reportHash: out.reportHash, charged: out.charged });
          void refresh();
        } catch (e: any) {
          set({ status: "failed", stage: "failed", error: /rejected|denied/i.test(String(e?.message)) ? "You rejected the signature. Nothing was charged." : String(e?.message ?? e).split("\n")[0] });
        }
      },
      closeScan: () => setScan(null),
    };
  }, [oc, d, send, needWallet, askUser, toast, refresh, router, isConnected, openConnectModal, address, explorer, names, labels, prefs, vigilUrl, switchChainAsync]);

  const shops = useMemo(() => {
    try {
      return JSON.parse(config?.SHOPS || "[]") as { slug: string; address: string }[];
    } catch {
      return [];
    }
  }, [config]);

  const labelOf = useCallback(
    (a?: string) => {
      if (!a) return "";
      const l = a.toLowerCase();
      if (labels[l]) return labels[l]!;
      const s = shops.find((x) => x.address.toLowerCase() === l);
      if (s) return `${s.slug}-shop`;
      if (config?.VIGIL_CHECKOUT_ADDRESS?.toLowerCase() === l) return "VigilCheckout";
      if (config?.REPORT_VAULT_ADDRESS?.toLowerCase() === l) return "ReportVault";
      if (config?.VAULT_ADDRESS?.toLowerCase() === l) return "QuaestorVault";
      if (config?.VIGIL_REGISTRY_ADDRESS?.toLowerCase() === l) return "VigilRegistry";
      if (config?.TREES_ADDRESS?.toLowerCase() === l) return "QuaestorTrees";
      if (config?.LENS_ADDRESS?.toLowerCase() === l) return "QuaestorLens";
      return `${a.slice(0, 6)}…${a.slice(-4)}`;
    },
    [labels, shops, config],
  );

  const nameOf = useCallback(
    (id: string) => names[id] ?? (config?.DEMO_SESSION_ID && id === config.DEMO_SESSION_ID ? "Scout" : `Agent ${id}`),
    [names, config],
  );

  const ctx = {
    route,
    config: config ?? {},
    data,
    owner,
    address: address ?? "",
    readOnly,
    connected: isConnected,
    walletBusy: walletStatus === "reconnecting" || walletStatus === "connecting",
    wrongChain: isConnected && chainId !== appChain.id,
    chainName: appChain.name,
    chainId: appChain.id,
    explorer,
    scan,
    prefs,
    nameOf,
    labelOf,
    shops,
    modes: MODES,
  };

  return (
    <>
      <AppView page={route.page} agentId={route.id} ctx={ctx} actions={actions} />
      <FormModal spec={ask} onClose={(v) => {
        ask?.resolve(v);
        setAsk(null);
      }} />
      <MobileNav
        page={route.page}
        pending={((data.requests?.requests ?? []) as any[]).filter((r) => r.statusName === "Pending" && Number(r.expiresAt) > Date.now() / 1000).length}
        onGo={(pg) => actions.navigate(pg)}
      />
      <WalletMenu
        open={walletMenu && isConnected}
        address={address ?? ""}
        wallet={connector?.name ?? "Wallet"}
        wrongChain={isConnected && chainId !== appChain.id}
        chainName={appChain.name}
        explorer={explorer}
        balance={data.owner?.walletTusd8}
        vault={data.owner?.balance}
        onSwitch={() => void actions.switchNetwork()}
        onDisconnect={() => {
          setWalletMenu(false);
          disconnect();
        }}
        onClose={() => setWalletMenu(false)}
      />
      <Toasts toasts={toasts} onClose={(id) => setToasts((x) => x.filter((t) => t.id !== id))} />
    </>
  );
}
