import type { Address, PublicClient } from "viem";
import {
  quaestorVaultAbi,
  quaestorLensAbi,
  vigilRegistryAbi,
  vigilCheckoutAbi,
  MODES,
  TIER_NAMES,
  REQUEST_STATUSES,
  HOLD_STATUSES,
  SEVERITIES,
  flagNames,
  decisionName,
  reasonName,
  REASON_MESSAGES,
  type Deployment,
} from "@quaestor/aevum";

export type Reader = ReturnType<typeof createReader>;

/** Typed reads used by the console, the agent tools, the relayer and the demo. */
export function createReader(client: PublicClient, d: Deployment) {
  const vault = { address: d.vault, abi: quaestorVaultAbi } as const;
  const lens = { address: d.lens, abi: quaestorLensAbi } as const;
  const registry = { address: d.vigilRegistry, abi: vigilRegistryAbi } as const;

  return {
    client,
    deployment: d,

    async session(id: bigint) {
      const s = await client.readContract({ ...vault, functionName: "getSession", args: [id] });
      return { ...s, modeName: MODES[s.mode] ?? "Earned", tierName: TIER_NAMES[s.tier] ?? "Probation" };
    },

    async status(id: bigint) {
      const st = await client.readContract({ ...lens, functionName: "statusOf", args: [id] });
      return { ...st, tierName: TIER_NAMES[st.tier] ?? "Probation", modeName: MODES[st.mode] ?? "Earned" };
    },

    async sessionsOf(owner: Address) {
      const [ids, sessions, statuses] = await client.readContract({
        ...lens,
        functionName: "sessionsWithStatus",
        args: [owner],
      });
      return ids.map((id, i) => ({ id, session: sessions[i]!, status: statuses[i]! }));
    },

    async check(id: bigint, to: Address, amount: bigint) {
      const [decision, reason, tier, remaining] = await client.readContract({
        ...vault,
        functionName: "check",
        args: [id, to, amount],
      });
      const r = reasonName(reason);
      return { decision: decisionName(decision), reason: r, message: REASON_MESSAGES[r], tier, remaining };
    },

    async owner(owner: Address) {
      const [balance, held, frozen, guardian, outflowCap, outflowSpent, breakerTripped] = await Promise.all([
        client.readContract({ ...vault, functionName: "balanceOf", args: [owner] }),
        client.readContract({ ...vault, functionName: "heldOf", args: [owner] }),
        client.readContract({ ...vault, functionName: "frozen", args: [owner] }),
        client.readContract({ ...vault, functionName: "guardianOf", args: [owner] }),
        client.readContract({ ...vault, functionName: "outflowCapOf", args: [owner] }),
        client.readContract({ ...vault, functionName: "outflowSpentOf", args: [owner] }),
        client.readContract({ ...vault, functionName: "breakerTripped", args: [owner] }),
      ]);
      return { balance, held, frozen, guardian, outflowCap, outflowSpent, breakerTripped };
    },

    async request(reqId: bigint) {
      const q = await client.readContract({ ...vault, functionName: "getRequest", args: [reqId] });
      return { ...q, statusName: REQUEST_STATUSES[q.status] ?? "None", reasonName: reasonName(q.reason) };
    },

    async requestCount() {
      return client.readContract({ ...vault, functionName: "requestCount" });
    },

    async hold(holdId: bigint) {
      const h = await client.readContract({ ...vault, functionName: "getHold", args: [holdId] });
      return { ...h, statusName: HOLD_STATUSES[h.status] ?? "None" };
    },

    async allowed(id: bigint, payee: Address) {
      return client.readContract({ ...vault, functionName: "allowed", args: [id, payee] });
    },

    /** Vigil rating of a deployed contract (unrated for EOAs). */
    async rating(target: Address) {
      const code = await client.getCode({ address: target });
      const isContract = !!code && code !== "0x";
      const r = await client.readContract({ ...registry, functionName: "ratingOfAddress", args: [target] });
      return {
        isContract,
        severity: r.severity,
        severityName: SEVERITIES[r.severity] ?? "Unrated",
        flags: r.flags,
        flagNames: flagNames(r.flags),
        ratedAt: r.ratedAt,
        reportHash: r.reportHash,
        scanner: r.scanner,
      };
    },

    async scanPrice() {
      return client.readContract({ address: d.vigilCheckout, abi: vigilCheckoutAbi, functionName: "price" });
    },

    async tokenBalance(who: Address) {
      return client.readContract({
        address: d.tusd8,
        abi: [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] }] as const,
        functionName: "balanceOf",
        args: [who],
      });
    },
  };
}
