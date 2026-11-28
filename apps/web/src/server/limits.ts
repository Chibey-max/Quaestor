import "server-only";

/**
 * Rate limits and the demo lock in a shared store (Upstash/any Redis via REDIS_URL), with an in-memory fallback
 * for local runs. Serverless instances don't share memory, so production needs REDIS_URL.
 */
type RedisLike = {
  incr(k: string): Promise<number>;
  expire(k: string, s: number): Promise<unknown>;
  set(k: string, v: string, ...args: (string | number)[]): Promise<unknown>;
  del(k: string): Promise<unknown>;
};

let redis: RedisLike | null | undefined;
async function getRedis(): Promise<RedisLike | null> {
  if (redis !== undefined) return redis;
  if (!process.env.REDIS_URL) return (redis = null);
  const mod = await import("ioredis");
  const Redis = (mod.default ?? mod) as unknown as new (url: string, o?: object) => RedisLike;
  redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
  return redis;
}

const mem = new Map<string, { n: number; reset: number }>();
const memLocks = new Map<string, number>();

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const r = await getRedis();
  if (r) {
    const k = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`;
    const n = await r.incr(k);
    if (n === 1) await r.expire(k, windowSec);
    return n <= limit;
  }
  const now = Date.now();
  const cur = mem.get(key);
  if (!cur || cur.reset < now) {
    mem.set(key, { n: 1, reset: now + windowSec * 1000 });
    return true;
  }
  cur.n += 1;
  return cur.n <= limit;
}

/** One demo run at a time (the demo agent has one session and one nonce space). */
export async function acquireLock(name: string, ttlSec: number): Promise<boolean> {
  const r = await getRedis();
  if (r) return (await r.set(`lock:${name}`, "1", "EX", ttlSec, "NX")) === "OK";
  const until = memLocks.get(name) ?? 0;
  if (until > Date.now()) return false;
  memLocks.set(name, Date.now() + ttlSec * 1000);
  return true;
}

export async function releaseLock(name: string) {
  const r = await getRedis();
  if (r) await r.del(`lock:${name}`);
  else memLocks.delete(name);
}

export function ipOf(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
