import { isAddress, type Hex } from "viem";
import { fmtUsd, formatUsd } from "@quaestor/aevum";
import { server } from "@/server/env";
import { indexer } from "@/server/indexer";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every hold on an owner's sessions: authorized, captured or voided, with live status for open ones. */
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner");
  if (!owner || !isAddress(owner)) return fail(400, "BadInput", "?owner=<address> is required");
  try {
    const { reader } = server();
    await indexer.sync();
    const rows = indexer.forOwner(owner);
    const byId = new Map<string, Record<string, unknown>>();
    for (const r of rows) {
      const a = r.args;
      if (r.name === "HoldAuthorized") {
        byId.set(String(a.holdId), { holdId: String(a.holdId), sessionId: String(a.id), merchant: a.merchant, amount: String(a.amount), amountFmt: formatUsd(BigInt(String(a.amount))), ref: a.ref, expiresAt: Number(a.expiresAt), block: r.blockNumber, authTx: r.txUrl, status: "Open" });
      } else if (r.name === "HoldCaptured" && byId.has(String(a.holdId))) {
        Object.assign(byId.get(String(a.holdId))!, { status: "Captured", captured: String(a.amount), capturedFmt: formatUsd(BigInt(String(a.amount))), released: String(a.released), endTx: r.txUrl, endBlock: r.blockNumber });
      } else if (r.name === "HoldVoided" && byId.has(String(a.holdId))) {
        Object.assign(byId.get(String(a.holdId))!, { status: "Voided", endTx: r.txUrl, endBlock: r.blockNumber });
      }
    }
    const holds = [...byId.values()].reverse();
    const now = Math.floor(Date.now() / 1000);
    let reserved = 0n;
    let captured24 = 0n;
    for (const h of holds) {
      if (h.status === "Open") {
        const live = await reader.hold(BigInt(String(h.holdId))).catch(() => null);
        if (live && live.statusName !== "Open") h.status = live.statusName;
        else reserved += BigInt(String(h.amount));
      }
      if (h.status === "Captured" && h.captured) captured24 += BigInt(String(h.captured));
      h.expired = h.status === "Open" && Number(h.expiresAt) <= now;
      h.secondsLeft = Math.max(0, Number(h.expiresAt) - now);
      void (h.ref as Hex);
    }
    return json({ ok: true, owner, holds, reserved: fmtUsd(reserved), reservedFmt: formatUsd(reserved), capturedFmt: formatUsd(captured24) });
  } catch (e) {
    return internal(e);
  }
}
