import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Report, ScanInput, Stage } from "./pipeline/types.ts";
import type { VerifiedSource } from "./verify.ts";

export type ScanStatus = "quoted" | "running" | "done" | "failed";

export interface ScanRecord {
  scanId: `0x${string}`;
  input: ScanInput;
  inputHash: `0x${string}`;
  createdAt: number;
  expiresAt: number;
  status: ScanStatus;
  stage?: Stage;
  scheme?: "eip3009-authorize-capture" | "quaestor-hold";
  payer?: string;
  holdId?: string;
  sessionId?: string;
  severity?: string;
  reportHash?: `0x${string}`;
  txRating?: string;
  txCapture?: string;
  txVoid?: string;
  charged?: boolean;
  error?: string;
}

export interface Store {
  putScan(r: ScanRecord): Promise<void>;
  getScan(id: string): Promise<ScanRecord | undefined>;
  updateScan(id: string, patch: Partial<ScanRecord>): Promise<ScanRecord | undefined>;
  putReport(hash: string, report: Report): Promise<void>;
  getReport(hash: string): Promise<Report | undefined>;
  listReports(limit: number): Promise<{ hash: string; report: Report }[]>;
  putSource(v: VerifiedSource): Promise<void>;
  getSource(codehash: string): Promise<VerifiedSource | undefined>;
}

/** In-memory store, optionally persisted as JSON files (good enough for one worker container). */
export class MemoryStore implements Store {
  private scans = new Map<string, ScanRecord>();
  private reports = new Map<string, Report>();
  private sources = new Map<string, VerifiedSource>();
  constructor(private dir?: string) {
    if (dir) {
      mkdirSync(dir, { recursive: true });
      const f = join(dir, "state.json");
      if (existsSync(f)) {
        const j = JSON.parse(readFileSync(f, "utf8")) as { scans: ScanRecord[]; reports: [string, Report][]; sources?: VerifiedSource[] };
        for (const s of j.scans) this.scans.set(s.scanId.toLowerCase(), s);
        for (const [h, r] of j.reports) this.reports.set(h.toLowerCase(), r);
        for (const v of j.sources ?? []) this.sources.set(v.codehash.toLowerCase(), v);
      }
    }
  }
  private persist() {
    if (!this.dir) return;
    const scans = [...this.scans.values()].slice(-2000);
    writeFileSync(join(this.dir, "state.json"), JSON.stringify({ scans, reports: [...this.reports.entries()].slice(-2000), sources: [...this.sources.values()].slice(-500) }));
  }
  async putScan(r: ScanRecord) {
    this.scans.set(r.scanId.toLowerCase(), r);
    this.persist();
  }
  async getScan(id: string) {
    return this.scans.get(id.toLowerCase());
  }
  async updateScan(id: string, patch: Partial<ScanRecord>) {
    const cur = this.scans.get(id.toLowerCase());
    if (!cur) return undefined;
    const next = { ...cur, ...patch };
    this.scans.set(id.toLowerCase(), next);
    this.persist();
    return next;
  }
  async putReport(hash: string, report: Report) {
    this.reports.set(hash.toLowerCase(), report);
    this.persist();
  }
  async getReport(hash: string) {
    return this.reports.get(hash.toLowerCase());
  }
  async putSource(v: VerifiedSource) {
    this.sources.set(v.codehash.toLowerCase(), v);
    this.persist();
  }
  async getSource(codehash: string) {
    return this.sources.get(codehash.toLowerCase());
  }
  async listReports(limit: number) {
    return [...this.reports.entries()]
      .slice(-limit)
      .reverse()
      .map(([hash, report]) => ({ hash, report }));
  }
}

/** Postgres store (Neon or Supabase). Tables are created on first use. */
export class PgStore implements Store {
  private ready: Promise<void>;
  constructor(private pool: { query: (q: string, v?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }) {
    this.ready = (async () => {
      await pool.query(`create table if not exists vigil_scans (scan_id text primary key, data jsonb not null, updated_at timestamptz default now())`);
      await pool.query(`create table if not exists vigil_reports (hash text primary key, report jsonb not null, created_at timestamptz default now())`);
      await pool.query(`create table if not exists vigil_sources (codehash text primary key, data jsonb not null)`);
    })();
  }
  async putScan(r: ScanRecord) {
    await this.ready;
    await this.pool.query(`insert into vigil_scans (scan_id, data) values ($1, $2) on conflict (scan_id) do update set data = $2, updated_at = now()`, [r.scanId.toLowerCase(), r]);
  }
  async getScan(id: string) {
    await this.ready;
    const { rows } = await this.pool.query(`select data from vigil_scans where scan_id = $1`, [id.toLowerCase()]);
    return rows[0]?.data as ScanRecord | undefined;
  }
  async updateScan(id: string, patch: Partial<ScanRecord>) {
    const cur = await this.getScan(id);
    if (!cur) return undefined;
    const next = { ...cur, ...patch };
    await this.putScan(next);
    return next;
  }
  async putReport(hash: string, report: Report) {
    await this.ready;
    await this.pool.query(`insert into vigil_reports (hash, report) values ($1, $2) on conflict (hash) do nothing`, [hash.toLowerCase(), report]);
  }
  async getReport(hash: string) {
    await this.ready;
    const { rows } = await this.pool.query(`select report from vigil_reports where hash = $1`, [hash.toLowerCase()]);
    return rows[0]?.report as Report | undefined;
  }
  async putSource(v: VerifiedSource) {
    await this.ready;
    await this.pool.query(`insert into vigil_sources (codehash, data) values ($1, $2) on conflict (codehash) do update set data = $2`, [v.codehash.toLowerCase(), v]);
  }
  async getSource(codehash: string) {
    await this.ready;
    const { rows } = await this.pool.query(`select data from vigil_sources where codehash = $1`, [codehash.toLowerCase()]);
    return rows[0]?.data as VerifiedSource | undefined;
  }
  async listReports(limit: number) {
    await this.ready;
    const { rows } = await this.pool.query(`select hash, report from vigil_reports order by created_at desc limit $1`, [limit]);
    return rows.map((r) => ({ hash: String(r.hash), report: r.report as Report }));
  }
}

export async function createStore(): Promise<Store> {
  if (process.env.DATABASE_URL) {
    const pg = await import("pg");
    const Pool = (pg.default ?? pg).Pool;
    return new PgStore(new Pool({ connectionString: process.env.DATABASE_URL, max: 4 }) as never);
  }
  return new MemoryStore(process.env.VIGIL_DATA_DIR ?? ".vigil-data");
}

// ---- rate limiting --------------------------------------------------------------------------

export interface RateLimiter {
  hit(key: string, limit: number, windowSec: number): Promise<boolean>;
}

export class MemoryRateLimiter implements RateLimiter {
  private m = new Map<string, { n: number; reset: number }>();
  async hit(key: string, limit: number, windowSec: number) {
    const now = Date.now();
    const cur = this.m.get(key);
    if (!cur || cur.reset < now) {
      this.m.set(key, { n: 1, reset: now + windowSec * 1000 });
      return true;
    }
    cur.n += 1;
    return cur.n <= limit;
  }
}

export class RedisRateLimiter implements RateLimiter {
  constructor(private redis: { incr(k: string): Promise<number>; expire(k: string, s: number): Promise<unknown> }) {}
  async hit(key: string, limit: number, windowSec: number) {
    const k = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`;
    const n = await this.redis.incr(k);
    if (n === 1) await this.redis.expire(k, windowSec);
    return n <= limit;
  }
}

export async function createRateLimiter(): Promise<RateLimiter> {
  if (process.env.REDIS_URL) {
    const mod = await import("ioredis");
    type RedisLike = { incr(k: string): Promise<number>; expire(k: string, s: number): Promise<unknown> };
    const Redis = (mod.default ?? mod) as unknown as new (url: string) => RedisLike;
    return new RedisRateLimiter(new Redis(process.env.REDIS_URL));
  }
  return new MemoryRateLimiter();
}
