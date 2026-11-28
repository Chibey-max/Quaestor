import { isAddress, type Address } from "viem";
import { parseUsd, fmtUsd, explorerTx, REASON_MESSAGES, type ReasonName } from "@quaestor/aevum";
import { buyFromShop, VigilClient, type QuaestorAgent, SHOPS } from "@quaestor/sdk";

/**
 * The tools shared by Scout and the MCP server. Every result is structured data the model reads; nothing a
 * tool returns can change the agent's policy, which lives on-chain.
 */
export interface ToolDef {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, { type: string; description: string; enum?: string[] }>; required: string[] };
}

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "quaestor_status",
    description: "Your tier, what you can still spend in this 24-hour window, strikes, and progress to the next tier.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "quaestor_check",
    description: "Free preflight: would a payment of `amount` tUSD8 to `to` settle, go to the owner for approval, or be blocked? Moves no money.",
    parameters: {
      type: "object",
      properties: { to: { type: "string", description: "Payee address (0x...)" }, amount: { type: "string", description: "Amount in tUSD8, e.g. \"0.05\"" } },
      required: ["to", "amount"],
    },
  },
  {
    name: "quaestor_pay",
    description: "Pay `amount` tUSD8 to `to` from your owner's vault. Returns paid, pending approval, or blocked with the reason. Paying a non-approved address records a strike and lowers your tier.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "Payee address (0x...)" },
        amount: { type: "string", description: "Amount in tUSD8, e.g. \"0.05\"" },
        ref: { type: "string", description: "Short reference, e.g. an order id" },
      },
      required: ["to", "amount"],
    },
  },
  {
    name: "quaestor_hold",
    description: "Reserve `amount` tUSD8 for a pay-on-delivery merchant; the merchant captures only what it delivers.",
    parameters: {
      type: "object",
      properties: {
        merchant: { type: "string", description: "Merchant address" },
        amount: { type: "string", description: "Amount in tUSD8" },
        ref: { type: "string", description: "Order reference" },
        ttl: { type: "string", description: "Seconds the hold lasts (default 600)" },
      },
      required: ["merchant", "amount"],
    },
  },
  {
    name: "vigil_rating",
    description: "Read the on-chain Vigil risk rating of a contract address (Unrated, Low, Medium, High, Critical). Wallets need no rating.",
    parameters: { type: "object", properties: { address: { type: "string", description: "Contract address" } }, required: ["address"] },
  },
  {
    name: "vigil_scan",
    description: "Buy a Vigil risk scan (0.05 tUSD8 from your budget, charged only if it succeeds) for a contract you need to pay, then return its rating.",
    parameters: { type: "object", properties: { address: { type: "string", description: "Contract address" } }, required: ["address"] },
  },
  {
    name: "shop_buy",
    description: "Buy data from a pay-on-delivery shop (HTTP 402). Shops: weather (0.02), news (0.03), prices (0.04).",
    parameters: { type: "object", properties: { shop: { type: "string", description: "Shop name", enum: SHOPS.map((s) => s.slug) } }, required: ["shop"] },
  },
];

export interface ToolContext {
  agent: QuaestorAgent;
  vigil?: VigilClient;
  shopBaseUrl?: string;
  explorerUrl?: string;
}

export interface ToolResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  txs: { label: string; hash: string; url: string }[];
}

const addrArg = (v: unknown, name: string): Address => {
  if (typeof v !== "string" || !isAddress(v)) throw new Error(`${name} must be an 0x address`);
  return v as Address;
};
const amtArg = (v: unknown): bigint => {
  const s = String(v ?? "").trim();
  if (!/^\d+(\.\d{1,6})?$/.test(s)) throw new Error("amount must be a decimal tUSD8 amount like 0.05");
  const a = parseUsd(s);
  if (a <= 0n) throw new Error("amount must be more than zero");
  return a;
};

export async function runTool(ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const ex = ctx.explorerUrl ?? ctx.agent.d.explorerUrl;
  const tx = (label: string, hash?: string) => (hash ? [{ label, hash, url: explorerTx(hash, ex) }] : []);
  try {
    switch (name) {
      case "quaestor_status": {
        const s = await ctx.agent.status();
        return {
          ok: true,
          summary: `Tier ${s.tier} (${s.tierName}). Per payment up to ${fmtUsd(s.perTxCap)}, ${fmtUsd(s.windowRemaining)} left today. Strikes: ${s.strikes24h}.${s.promoteAfter ? ` ${s.cleanCount}/${s.promoteAfter} clean payments to next tier.` : ""}${s.active ? "" : " Session is NOT active."}`,
          data: { tier: s.tier, tierName: s.tierName, perTxCap: fmtUsd(s.perTxCap), windowCap: fmtUsd(s.windowCap), spent: fmtUsd(s.spentInWindow), remaining: fmtUsd(s.windowRemaining), cleanCount: s.cleanCount, promoteAfter: s.promoteAfter, strikes24h: s.strikes24h, active: s.active },
          txs: [],
        };
      }
      case "quaestor_check": {
        const c = await ctx.agent.check(addrArg(args.to, "to"), amtArg(args.amount));
        return { ok: true, summary: `${c.decision}: ${c.message}`, data: { decision: c.decision, reason: c.reason, tier: c.tier, remaining: fmtUsd(c.remaining) }, txs: [] };
      }
      case "quaestor_pay": {
        const r = await ctx.agent.pay(addrArg(args.to, "to"), amtArg(args.amount), String(args.ref ?? ""));
        return {
          ok: r.decision === "Paid",
          summary: `${r.decision === "Paid" ? "Paid" : r.decision === "NeedsApproval" ? "Sent to the owner for approval" : "Blocked"}: ${r.message}${r.demoted ? (r.demoted.from === r.demoted.to ? " Already at the lowest tier; the strike still counts toward a pause." : ` Demoted from tier ${r.demoted.from} to ${r.demoted.to}.`) : ""}${r.promoted ? ` Promoted to tier ${r.promoted.to}!` : ""}${r.paused ? " Session paused." : ""}`,
          data: { decision: r.decision, reason: r.reason, requestId: r.requestId?.toString(), promoted: r.promoted, demoted: r.demoted, paused: !!r.paused },
          txs: tx("payment", r.txHash),
        };
      }
      case "quaestor_hold": {
        const r = await ctx.agent.hold(addrArg(args.merchant, "merchant"), amtArg(args.amount), String(args.ref ?? ""), Number(args.ttl ?? 600));
        return { ok: r.decision === "Paid", summary: r.decision === "Paid" ? `Hold #${r.holdId} authorized.` : `Hold declined: ${r.message}`, data: { decision: r.decision, reason: r.reason, holdId: r.holdId?.toString() }, txs: tx("hold", r.txHash) };
      }
      case "vigil_rating": {
        const r = await ctx.agent.rating(addrArg(args.address, "address"));
        if (!r.isContract) return { ok: true, summary: "That is a wallet, not a contract: no rating needed.", data: { isContract: false }, txs: [] };
        return { ok: true, summary: `Vigil rating: ${r.severityName}${r.flagNames.length ? ` (${r.flagNames.join(", ")})` : ""}.`, data: { severity: r.severityName, flags: r.flagNames, reportHash: r.reportHash }, txs: [] };
      }
      case "vigil_scan": {
        if (!ctx.vigil) throw new Error("Vigil is not configured");
        const target = addrArg(args.address, "address");
        const res = await ctx.vigil.scanAsAgent(ctx.agent, { target });
        const b = res.body as { ok?: boolean; charged?: boolean; message?: string; report?: { severity: string; findings: { title: string; severity: string }[]; injectionAttempts: unknown[]; txRating?: string; txCapture?: string } };
        if (!b.ok || !b.report) return { ok: false, summary: `Scan failed: ${b.message ?? "unknown error"} You were not charged.`, data: b as Record<string, unknown>, txs: [] };
        const r = b.report;
        return {
          ok: true,
          summary: `Vigil rated it ${r.severity}. Top findings: ${r.findings.slice(0, 3).map((f) => `${f.title} (${f.severity})`).join("; ") || "none"}.${r.injectionAttempts.length ? " Injection attempts found." : ""}`,
          data: { severity: r.severity, findings: r.findings.slice(0, 5), injectionAttempts: r.injectionAttempts.length },
          txs: [...tx("rating", r.txRating), ...tx("scan fee", r.txCapture)],
        };
      }
      case "shop_buy": {
        const slug = String(args.shop ?? "");
        if (!SHOPS.some((s) => s.slug === slug)) throw new Error("Unknown shop");
        if (!ctx.shopBaseUrl) throw new Error("No shop URL configured");
        const before = await ctx.agent.status().catch(() => null);
        const r = await buyFromShop(ctx.agent, `${ctx.shopBaseUrl.replace(/\/$/, "")}/shop/${slug}`);
        if (!r.ok) return { ok: false, summary: `Could not buy ${slug}: ${r.message}`, data: { decision: r.decision, reason: r.reason }, txs: tx("hold", r.holdTx) };
        const after = await ctx.agent.status().catch(() => null);
        const promoted = before && after && after.tier > before.tier ? ` Clean payment: promoted to tier ${after.tier} (${after.tierName}), limits went up to ${fmtUsd(after.perTxCap)} per payment.` : "";
        return { ok: true, summary: `Bought ${slug} for ${fmtUsd(r.price)} (hold captured on delivery).${promoted}`, data: { ...r.data, promoted: !!promoted }, txs: [...tx("hold", r.holdTx), ...tx("capture", r.captureTx)] };
      }
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  } catch (e) {
    const msg = String((e as Error).message ?? e).split("\n")[0]!;
    return { ok: false, summary: `Error: ${msg}`, data: { error: msg }, txs: [] };
  }
}

export const reasonText = (r: ReasonName) => REASON_MESSAGES[r];
