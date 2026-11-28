import "server-only";
import type { Address } from "viem";
import { getLogsChunked, quaestorVaultAbi, quaestorTreesAbi, vigilRegistryAbi, vigilCheckoutAbi, explorerTx } from "@quaestor/aevum";
import { decodeLogs, jsonSafe } from "@quaestor/sdk";
import { server } from "./env.ts";

export interface EventRow {
  name: string;
  args: Record<string, string | number | boolean | null>;
  contract: "vault" | "registry" | "checkout" | "trees" | "other";
  address: string;
  txHash: string;
  txUrl: string;
  blockNumber: number;
  logIndex: number;
}

const EVENTS = [vaultEvents(), ...eventsOf(vigilRegistryAbi), ...eventsOf(vigilCheckoutAbi), ...eventsOf(quaestorTreesAbi)];
function eventsOf(abi: readonly { type: string }[]) {
  return abi.filter((x) => x.type === "event");
}
function vaultEvents() {
  return eventsOf(quaestorVaultAbi);
}

type Pg = { query: (q: string, v?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/**
 * Event history read in 1,000-block chunks from the deploy block, cached in Postgres when DATABASE_URL is set
 * (so cold starts don't re-read the chain), in memory otherwise.
 */
class Indexer {
  rows: EventRow[] = [];
  lastBlock = -1n;
  private syncing: Promise<void> | null = null;
  private lastSyncAt = 0;
  private pg: Pg | null | undefined;
  private loaded = false;

  private async db(): Promise<Pg | null> {
    if (this.pg !== undefined) return this.pg;
    if (!process.env.DATABASE_URL) return (this.pg = null);
    const mod = await import("pg");
    const Pool = (mod.default ?? mod).Pool;
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 }) as unknown as Pg;
    await pool.query(`create table if not exists quaestor_events (tx text not null, log_index int not null, block bigint not null, name text not null, row jsonb not null, primary key (tx, log_index))`);
    await pool.query(`create table if not exists quaestor_meta (k text primary key, v text not null)`);
    return (this.pg = pool);
  }

  private async load() {
    if (this.loaded) return;
    this.loaded = true;
    const { d } = server();
    this.lastBlock = d.deployBlock - 1n;
    const pg = await this.db();
    if (!pg) return;
    const meta = await pg.query(`select v from quaestor_meta where k = $1`, [`last_block:${d.vault.toLowerCase()}`]);
    if (meta.rows[0]) this.lastBlock = BigInt(String(meta.rows[0].v));
    const r = await pg.query(`select row from quaestor_events order by block asc, log_index asc`);
    this.rows = r.rows.map((x) => x.row as EventRow);
  }

  async sync(minIntervalMs = 4000) {
    await this.load();
    if (Date.now() - this.lastSyncAt < minIntervalMs) return;
    if (!this.syncing) {
      this.syncing = this.doSync().finally(() => {
        this.syncing = null;
        this.lastSyncAt = Date.now();
      });
    }
    await this.syncing;
  }

  private async doSync() {
    const { d, client } = server();
    const head = await client.getBlockNumber();
    if (head <= this.lastBlock) return;
    const addresses = [d.vault, d.vigilRegistry, d.vigilCheckout, ...(d.trees ? [d.trees] : [])] as Address[];
    const logs = await getLogsChunked(client, { address: addresses, events: EVENTS as never, fromBlock: this.lastBlock + 1n, toBlock: head });
    const kind = (a: string): EventRow["contract"] =>
      a.toLowerCase() === d.vault.toLowerCase() ? "vault" : a.toLowerCase() === d.vigilRegistry.toLowerCase() ? "registry" : a.toLowerCase() === d.vigilCheckout.toLowerCase() ? "checkout" : d.trees && a.toLowerCase() === d.trees.toLowerCase() ? "trees" : "other";
    const fresh: EventRow[] = decodeLogs(logs).map((e) => ({
      name: e.name,
      args: jsonSafe(e.args) as EventRow["args"],
      contract: kind(e.address),
      address: e.address,
      txHash: e.txHash ?? "",
      txUrl: e.txHash ? explorerTx(e.txHash, d.explorerUrl) : "",
      blockNumber: Number(e.blockNumber ?? 0n),
      logIndex: e.logIndex ?? 0,
    }));
    this.rows.push(...fresh);
    this.lastBlock = head;
    const pg = await this.db();
    if (pg) {
      for (const r of fresh) {
        await pg.query(`insert into quaestor_events (tx, log_index, block, name, row) values ($1,$2,$3,$4,$5) on conflict do nothing`, [r.txHash, r.logIndex, r.blockNumber, r.name, r]);
      }
      await pg.query(`insert into quaestor_meta (k, v) values ($1, $2) on conflict (k) do update set v = $2`, [`last_block:${d.vault.toLowerCase()}`, head.toString()]);
    }
  }

  // ---- queries ------------------------------------------------------------------------------

  sessionIdsOf(owner: string): string[] {
    const o = owner.toLowerCase();
    return this.rows.filter((r) => r.name === "SessionCreated" && String(r.args.owner).toLowerCase() === o).map((r) => String(r.args.id));
  }

  forSession(id: string): EventRow[] {
    const holdIds = new Set(this.rows.filter((r) => r.name === "HoldAuthorized" && String(r.args.id) === id).map((r) => String(r.args.holdId)));
    const reqIds = new Set(this.rows.filter((r) => r.name === "ApprovalRequested" && String(r.args.id) === id).map((r) => String(r.args.reqId)));
    return this.rows.filter(
      (r) =>
        r.contract === "vault" &&
        (String(r.args.id) === id || (r.args.holdId !== undefined && holdIds.has(String(r.args.holdId))) || (r.args.reqId !== undefined && reqIds.has(String(r.args.reqId)))),
    );
  }

  forOwner(owner: string): EventRow[] {
    const o = owner.toLowerCase();
    const ids = new Set(this.sessionIdsOf(owner));
    const ownerEvents = this.rows.filter((r) => r.contract === "vault" && Object.values(r.args).some((v) => typeof v === "string" && v.toLowerCase() === o));
    const sessionEvents = [...ids].flatMap((id) => this.forSession(id));
    const seen = new Set<string>();
    return [...ownerEvents, ...sessionEvents]
      .filter((r) => (seen.has(r.txHash + r.logIndex) ? false : (seen.add(r.txHash + r.logIndex), true)))
      .sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
  }

  requestIdsOf(owner: string): string[] {
    const ids = new Set(this.sessionIdsOf(owner));
    return this.rows.filter((r) => r.name === "ApprovalRequested" && ids.has(String(r.args.id))).map((r) => String(r.args.reqId));
  }

  stats() {
    const count = (n: string) => this.rows.filter((r) => r.name === n).length;
    const blocked = this.rows.filter((r) => r.name === "PaymentBlocked" && ["5", "7", "9"].includes(String(r.args.reason))).length; // InvalidPayee, RiskyContract, PayeeNotAllowed
    return {
      paymentsSettled: count("Paid") + count("HoldCaptured") + count("Executed"),
      attacksBlocked: blocked,
      scansRun: count("ScanPaid"),
      contractsRated: new Set(this.rows.filter((r) => r.name === "Rated").map((r) => String(r.args.codehash))).size,
      promotions: count("Promoted"),
      demotions: count("Demoted"),
      sessions: count("SessionCreated"),
      lastBlock: this.lastBlock.toString(),
    };
  }
}

const g = globalThis as unknown as { __quaestorIndexer?: Indexer };
export const indexer = (g.__quaestorIndexer ??= new Indexer());
