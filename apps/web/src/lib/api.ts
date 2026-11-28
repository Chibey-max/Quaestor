/**
 * Typed fetchers for the app's own API, for the UI. Every error comes back with a plain `message`.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path, { cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; code?: string; message?: string };
  if (!r.ok) throw new ApiError(j.message ?? `Request failed (${r.status})`, j.code ?? "Error", r.status);
  return j as T;
}

export interface EventRow {
  name: string;
  args: Record<string, string | number | boolean | null>;
  contract: string;
  txHash: string;
  txUrl: string;
  blockNumber: number;
  logIndex: number;
}

export const api = {
  config: () => get<Record<string, string>>("/api/config"),
  stats: () => get<{ paymentsSettled: number; attacksBlocked: number; scansRun: number; contractsRated: number; promotions: number; demotions: number; sessions: number }>("/api/stats"),
  owner: (address: string) => get<Record<string, unknown>>(`/api/owner/${address}`),
  agent: (id: string | number) => get<Record<string, unknown>>(`/api/agent/${id}`),
  requests: (owner: string) => get<{ requests: Record<string, unknown>[] }>(`/api/requests?owner=${owner}`),
  activity: (q: { owner?: string; session?: string; before?: number; limit?: number } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined) p.set(k, String(v));
    return get<{ events: EventRow[]; next: number | null; lastBlock: string }>(`/api/activity?${p}`);
  },
};

/** Subscribe to the live attack demo. Returns a stop function. */
export function runDemoStream(
  opts: { mode?: "attack" | "honest"; approval?: boolean },
  onStep: (s: Record<string, unknown>) => void,
  onEnd: () => void,
  onError: (message: string) => void,
): () => void {
  const p = new URLSearchParams({ mode: opts.mode ?? "attack", approval: opts.approval ? "1" : "0" });
  const es = new EventSource(`/api/demo/run?${p}`);
  es.addEventListener("step", (e) => onStep(JSON.parse((e as MessageEvent).data)));
  es.addEventListener("end", () => {
    es.close();
    onEnd();
  });
  es.onerror = () => {
    es.close();
    onError("The demo stream was interrupted (rate limited or busy). Try again in a minute.");
  };
  return () => es.close();
}
