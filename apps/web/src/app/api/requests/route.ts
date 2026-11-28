import { isAddress, type Address } from "viem";
import { REASON_MESSAGES, fmtUsd } from "@quaestor/aevum";
import { server } from "@/server/env";
import { indexer } from "@/server/indexer";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Approvals inbox: pending requests (with Vigil rating if the payee is a contract) and queued ones with countdowns. */
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner");
  if (!owner || !isAddress(owner)) return fail(400, "BadInput", "?owner=<address> is required");
  try {
    const { reader } = server();
    await indexer.sync();
    const ids = indexer.requestIdsOf(owner);
    const now = Math.floor(Date.now() / 1000);
    const rows = await Promise.all(
      ids.map(async (id) => {
        const q = await reader.request(BigInt(id));
        const rating = await reader.rating(q.to as Address).catch(() => null);
        return {
          id,
          ...q,
          amountFmt: fmtUsd(q.amount),
          message: REASON_MESSAGES[q.reasonName],
          rating: rating?.isContract ? { severity: rating.severityName, flags: rating.flagNames } : null,
          expiresAt: q.statusName === "Pending" ? Number(q.createdAt) + 86400 : q.statusName === "Queued" ? Number(q.executeAfter) + 86400 : null,
          secondsUntilExecutable: q.statusName === "Queued" ? Math.max(0, Number(q.executeAfter) - now) : null,
        };
      }),
    );
    const order = ["Pending", "Queued", "Executed", "Rejected", "Cancelled", "Expired"];
    rows.sort((a, b) => order.indexOf(a.statusName) - order.indexOf(b.statusName) || Number(b.id) - Number(a.id));
    return json({ ok: true, owner, requests: rows });
  } catch (e) {
    return internal(e);
  }
}
