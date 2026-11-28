import { handleShop, SHOPS, type ShopSlug } from "@quaestor/sdk";
import { server } from "@/server/env";
import { json, fail, internal } from "@/server/http";
import { rateLimit, ipOf } from "@/server/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Demo 402 sellers: weather 0.02, news 0.03, prices 0.04. Accept a Quaestor hold, deliver, capture. */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!SHOPS.some((s) => s.slug === slug)) return fail(404, "UnknownShop", "No such shop.");
  const { d, reader, shops } = server();
  const merchant = shops.get(slug as ShopSlug);
  if (!merchant) return fail(503, "NoShopKey", "Shop keys aren't configured (SHOP_SEED_PRIVATE_KEY).");
  if (!(await rateLimit(`shop:${ipOf(req)}`, 60, 60))) return fail(429, "RateLimited", "Too many requests.");
  try {
    const url = new URL(req.url);
    const r = await handleShop({ d, reader, merchant, slug: slug as ShopSlug, paymentHeader: req.headers.get("PAYMENT-SIGNATURE"), query: url.searchParams.get("q") ?? undefined });
    const headers: Record<string, string> = {};
    if (r.status === 402 && "accepts" in r.body) headers["PAYMENT-REQUIRED"] = Buffer.from(JSON.stringify(r.body)).toString("base64");
    if (r.status === 200) headers["PAYMENT-RESPONSE"] = Buffer.from(JSON.stringify({ success: true, transaction: r.body.captureTx, network: `eip155:${d.chainId}` })).toString("base64");
    return json(r.body, r.status, headers);
  } catch (e) {
    return internal(e);
  }
}
