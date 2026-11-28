import { isAddress } from "viem";
import { indexer } from "@/server/indexer";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** All events (or one owner's / one session's), newest first, with explorer links. ?owner= &session= &limit= &before=<block> */
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const owner = u.searchParams.get("owner");
    const session = u.searchParams.get("session");
    const limit = Math.min(500, Number(u.searchParams.get("limit") ?? 100));
    const before = u.searchParams.get("before");
    if (owner && !isAddress(owner)) return fail(400, "BadInput", "owner must be an address");
    await indexer.sync();
    let rows = owner ? indexer.forOwner(owner) : session ? indexer.forSession(session) : indexer.rows;
    if (before) rows = rows.filter((r) => r.blockNumber < Number(before));
    const page = [...rows].reverse().slice(0, limit);
    return json({ ok: true, lastBlock: indexer.lastBlock, events: page, next: page.length === limit ? page[page.length - 1]!.blockNumber : null });
  } catch (e) {
    return internal(e);
  }
}
