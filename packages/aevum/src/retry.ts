export interface RetryOpts {
  retries?: number;
  baseMs?: number;
  maxMs?: number;
  /** Return false to stop retrying (e.g. a revert is not transient). */
  shouldRetry?: (err: unknown) => boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry with exponential backoff and jitter. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOpts = {}): Promise<T> {
  const retries = opts.retries ?? 4;
  const base = opts.baseMs ?? 400;
  const max = opts.maxMs ?? 8000;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (opts.shouldRetry && !opts.shouldRetry(err)) throw err;
      if (i === retries) break;
      const delay = Math.min(max, base * 2 ** i) * (0.75 + Math.random() * 0.5);
      await sleep(delay);
    }
  }
  throw lastErr;
}

/** Transient RPC errors worth retrying; contract reverts are not. */
export function isTransient(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err).toLowerCase();
  if (msg.includes("revert") || msg.includes("execution reverted")) return false;
  return /timeout|timed out|econnreset|socket|fetch failed|429|502|503|504|rate limit|network|nonce too low|replacement/.test(msg);
}
