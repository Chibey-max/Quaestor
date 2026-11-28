import { fmtUsd, REASON_MESSAGES, reasonName, TIER_NAMES } from "@quaestor/aevum";
import { server } from "@/server/env";
import { indexer } from "@/server/indexer";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Agent detail: session, live status, Gradus timeline (promotions / demotions) and payments. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return fail(400, "BadInput", "id must be a number");
  try {
    const { reader } = server();
    const session = await reader.session(BigInt(id));
    if (session.owner === "0x0000000000000000000000000000000000000000") return fail(404, "NotFound", "No such session.");
    const [status] = await Promise.all([reader.status(BigInt(id)), indexer.sync()]);
    const events = indexer.forSession(id);
    const timeline = events
      .filter((e) => ["Promoted", "Demoted", "TierSet", "SessionPaused", "SessionResumed", "SessionRevoked", "AgentRotated", "SessionCreated"].includes(e.name))
      .map((e) => ({
        ...e,
        label:
          e.name === "Promoted"
            ? `Promoted to ${TIER_NAMES[Number(e.args.to)]}`
            : e.name === "Demoted"
              ? `Demoted to ${TIER_NAMES[Number(e.args.to)]}: ${REASON_MESSAGES[reasonName(Number(e.args.reason))]}`
              : e.name,
      }));
    const payments = events
      .filter((e) => ["Paid", "PaymentBlocked", "ApprovalRequested", "HoldAuthorized", "HoldCaptured", "HoldVoided", "Executed"].includes(e.name))
      .map((e) => ({
        ...e,
        amountFmt: e.args.amount !== undefined ? fmtUsd(BigInt(String(e.args.amount))) : undefined,
        message: e.args.reason !== undefined ? REASON_MESSAGES[reasonName(Number(e.args.reason))] : undefined,
      }))
      .reverse();
    return json({ ok: true, id, session, status, timeline, payments });
  } catch (e) {
    return internal(e);
  }
}
