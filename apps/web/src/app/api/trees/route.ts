import { isAddress } from "viem";
import { quaestorTreesAbi, formatUsd } from "@quaestor/aevum";
import { server } from "@/server/env";
import { indexer } from "@/server/indexer";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Budget trees on an owner's sessions: each root (lead) and its nodes, with live spend and status. */
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner");
  if (!owner || !isAddress(owner)) return fail(400, "BadInput", "?owner=<address> is required");
  try {
    const { d, client, reader } = server();
    if (!d.trees) return json({ ok: true, owner, trees: [] });
    await indexer.sync();
    const ids = new Set(indexer.sessionIdsOf(owner));
    const roots = indexer.rows.filter((r) => r.contract === "trees" && r.name === "TreeRegistered" && ids.has(String(r.args.sessionId)));
    const created = indexer.rows.filter((r) => r.contract === "trees" && r.name === "NodeCreated");
    const trees = await Promise.all(
      roots.map(async (root) => {
        const sessionId = String(root.args.sessionId);
        const [session, status] = await Promise.all([reader.session(BigInt(sessionId)), reader.status(BigInt(sessionId))]);
        const nodeIds = [String(root.args.nodeId)];
        for (let i = 0; i < nodeIds.length; i++) for (const c of created) if (String(c.args.parent) === nodeIds[i]) nodeIds.push(String(c.args.nodeId));
        const nodes = await Promise.all(
          nodeIds.map(async (id) => {
            const [n, active] = await Promise.all([
              client.readContract({ address: d.trees!, abi: quaestorTreesAbi, functionName: "getNode", args: [BigInt(id)] }),
              client.readContract({ address: d.trees!, abi: quaestorTreesAbi, functionName: "isActive", args: [BigInt(id)] }),
            ]);
            return { id, parent: n.parent.toString(), agent: n.agent, depth: n.depth, strikes: n.strikes, paused: n.paused, revoked: n.revoked, active, perTxFmt: formatUsd(n.perTxCap), windowFmt: formatUsd(n.windowCap), spentFmt: formatUsd(n.spentInWindow), windowCap: n.windowCap.toString(), spent: n.spentInWindow.toString() };
          }),
        );
        return { sessionId, lead: root.args.lead, revoked: session.revoked, active: status.active, tierName: status.tierName, windowFmt: formatUsd(status.windowCap), spentFmt: formatUsd(status.spentInWindow), windowCap: status.windowCap.toString(), spent: status.spentInWindow.toString(), nodes };
      }),
    );
    return json({ ok: true, owner, trees });
  } catch (e) {
    return internal(e);
  }
}
