import { isAddress, type Address } from "viem";
import { server } from "@/server/env";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Console data in one call: balances, frozen, breaker, guardian, and every agent with tier and window spend. */
export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  if (!isAddress(address)) return fail(400, "BadInput", "Not an address.");
  try {
    const { reader } = server();
    const [owner, agents, wallet] = await Promise.all([reader.owner(address as Address), reader.sessionsOf(address as Address), reader.tokenBalance(address as Address)]);
    return json({ ok: true, address, walletTusd8: wallet, ...owner, agents });
  } catch (e) {
    return internal(e);
  }
}
