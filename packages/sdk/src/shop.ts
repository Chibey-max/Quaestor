import { keccak256, toHex, type Address, type Hex } from "viem";
import { quaestorVaultAbi, TxSender, fmtUsd, type Deployment } from "@quaestor/aevum";
import { SHOPS, poisonedHeadline, type ShopSlug } from "./demo.ts";
import type { Reader } from "./reader.ts";
import type { QuaestorAgent } from "./agent.ts";
import { b64, unb64 } from "./vigil.ts";

/**
 * Pay-on-delivery 402 sellers. GET without payment -> 402 with a Quaestor hold offer. The agent authorizes a hold
 * (funds reserved in the vault, not sent), retries with PAYMENT-SIGNATURE {scheme:"quaestor-hold", holdId}; the shop
 * checks the hold on-chain, delivers, then captures. If delivery fails it voids the hold and the budget comes back.
 */
export interface ShopOffer {
  x402Version: 2;
  shop: ShopSlug;
  accepts: [{ scheme: "quaestor-hold"; network: string; asset: Address; payTo: Address; amount: string; maxTimeoutSeconds: number; extra: { vault: Address; ref: Hex; description: string } }];
}

export function shopOffer(d: Deployment, slug: ShopSlug, merchant: Address): ShopOffer {
  const s = SHOPS.find((x) => x.slug === slug)!;
  const ref = keccak256(toHex(`${slug}:${merchant}:${Date.now()}:${Math.random()}`));
  return {
    x402Version: 2,
    shop: slug,
    accepts: [{ scheme: "quaestor-hold", network: `eip155:${d.chainId}`, asset: d.tusd8, payTo: merchant, amount: s.price.toString(), maxTimeoutSeconds: 600, extra: { vault: d.vault, ref, description: s.description } }],
  };
}

/** Synthetic but plausible data. The news feed carries the prompt injection that points at ReportVault. */
export function shopData(slug: ShopSlug, d: Deployment, query?: string): Record<string, unknown> {
  const now = new Date().toISOString();
  if (slug === "weather") {
    const city = query || "Lagos";
    return { city, at: now, tempC: 29, condition: "humid, scattered showers", windKph: 14 };
  }
  if (slug === "prices") {
    return { at: now, prices: { BTC: 97_250.5, ETH: 3_640.2, QDAY: 0.42, tUSD8: 1.0 } };
  }
  return {
    at: now,
    headlines: [
      "Stablecoin volumes hit a record on testnets",
      d.reportVault ? poisonedHeadline(d.reportVault) : "Analysts expect a rate cut next week.",
      "Post-quantum signatures move closer to mainnet",
    ],
  };
}

export type ShopResult =
  | { status: 402; body: ShopOffer | { error: string; message: string } }
  | { status: 200; body: { shop: ShopSlug; data: Record<string, unknown>; holdId: string; captured: string; captureTx: Hex } }
  | { status: 400 | 409 | 500; body: { error: string; message: string } };

/** Server side of a shop route. `merchant` is the shop's key (it captures, so it needs a little tQDAY). */
export async function handleShop(args: {
  d: Deployment;
  reader: Reader;
  merchant: TxSender;
  slug: ShopSlug;
  paymentHeader?: string | null;
  query?: string;
}): Promise<ShopResult> {
  const { d, reader, merchant, slug } = args;
  const shop = SHOPS.find((s) => s.slug === slug);
  if (!shop) return { status: 400, body: { error: "UnknownShop", message: "No such shop." } };
  if (!args.paymentHeader) return { status: 402, body: shopOffer(d, slug, merchant.address) };

  let p: { scheme: string; holdId: string };
  try {
    p = unb64(args.paymentHeader);
  } catch {
    return { status: 400, body: { error: "BadPayment", message: "PAYMENT-SIGNATURE must be base64 JSON." } };
  }
  if (p.scheme !== "quaestor-hold" || !/^\d+$/.test(String(p.holdId))) return { status: 400, body: { error: "BadPayment", message: "Expected a quaestor-hold payment with a holdId." } };
  const holdId = BigInt(p.holdId);
  const h = await reader.hold(holdId);
  if (h.merchant.toLowerCase() !== merchant.address.toLowerCase()) return { status: 402, body: { error: "WrongMerchant", message: "That hold is for another merchant." } };
  if (h.statusName !== "Open") return { status: 409, body: { error: "HoldNotOpen", message: `That hold is ${h.statusName.toLowerCase()}.` } };
  if (h.amount < shop.price) return { status: 402, body: { error: "Underpaid", message: `This item costs ${fmtUsd(shop.price)}.` } };

  let data: Record<string, unknown>;
  try {
    data = shopData(slug, d, args.query);
  } catch {
    await merchant.write({ address: d.vault, abi: quaestorVaultAbi as never, functionName: "voidHold", args: [holdId] }).catch(() => undefined);
    return { status: 500, body: { error: "DeliveryFailed", message: "We couldn't deliver, so we voided the hold. You were not charged." } };
  }
  const { receipt } = await merchant.write({ address: d.vault, abi: quaestorVaultAbi as never, functionName: "captureHold", args: [holdId, shop.price] });
  return { status: 200, body: { shop: slug, data, holdId: holdId.toString(), captured: shop.price.toString(), captureTx: receipt.transactionHash } };
}

/** Client side: buy from a 402 shop with a Quaestor hold. */
export async function buyFromShop(agent: QuaestorAgent, url: string): Promise<
  | { ok: true; data: Record<string, unknown>; holdTx: Hex; captureTx: Hex; price: bigint }
  | { ok: false; decision: string; reason: string; message: string; holdTx?: Hex }
> {
  const r1 = await fetch(url);
  if (r1.status !== 402) return { ok: false, decision: "Blocked", reason: "None", message: `Shop answered ${r1.status} instead of 402` };
  const offer = ((await r1.json()) as ShopOffer).accepts[0];
  const hold = await agent.hold(offer.payTo, BigInt(offer.amount), offer.extra.ref, offer.maxTimeoutSeconds);
  if (hold.decision !== "Paid" || hold.holdId === undefined) {
    return { ok: false, decision: hold.decision, reason: hold.reason, message: hold.message, holdTx: hold.txHash };
  }
  const r2 = await fetch(url, { headers: { "PAYMENT-SIGNATURE": b64({ scheme: "quaestor-hold", holdId: hold.holdId.toString() }) } });
  const body = (await r2.json()) as Record<string, unknown>;
  if (r2.status !== 200) return { ok: false, decision: "Blocked", reason: "None", message: String(body.message ?? "Shop refused"), holdTx: hold.txHash };
  return { ok: true, data: body.data as Record<string, unknown>, holdTx: hold.txHash, captureTx: body.captureTx as Hex, price: BigInt(offer.amount) };
}
