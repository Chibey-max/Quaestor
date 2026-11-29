import { isAddress, type Address } from "viem";
import { server } from "@/server/env";
import { indexer } from "@/server/indexer";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Allowlisted payees across an owner's sessions, with the sessions using each one and its Vigil rating. */
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner");
  if (!owner || !isAddress(owner)) return fail(400, "BadInput", "?owner=<address> is required");
  try {
    const { reader } = server();
    await indexer.sync();
    const ids = new Set(indexer.sessionIdsOf(owner));
    const map = new Map<string, { address: string; sessions: Set<string>; firstBlock: number }>();
    for (const r of indexer.rows) {
      if (r.name !== "PayeeSet" || !ids.has(String(r.args.id))) continue;
      const a = String(r.args.payee).toLowerCase();
      const e = map.get(a) ?? { address: String(r.args.payee), sessions: new Set<string>(), firstBlock: r.blockNumber };
      if (r.args.ok) e.sessions.add(String(r.args.id));
      else e.sessions.delete(String(r.args.id));
      map.set(a, e);
    }
    const payees = await Promise.all(
      [...map.values()]
        .filter((p) => p.sessions.size > 0)
        .map(async (p) => {
          const rating = await reader.rating(p.address as Address).catch(() => null);
          return { address: p.address, sessions: [...p.sessions], firstBlock: p.firstBlock, isContract: !!rating?.isContract, severity: rating?.severityName ?? "Unrated", flags: rating?.flagNames ?? [] };
        }),
    );
    return json({ ok: true, owner, payees });
  } catch (e) {
    return internal(e);
  }
}
