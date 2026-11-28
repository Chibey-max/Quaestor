import { relay, validatePayload, payloadKey, RelayError } from "@quaestor/sdk";
import { server } from "@/server/env";
import { rateLimit, ipOf } from "@/server/limits";
import { json, fail, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Gasless relayer. Submits only what an agent (or owner, for deposits) signed: it can't change payee or amount.
 * Simulates first, sends a legacy tx through one nonce queue, resubmits with more gas if stuck, and answers with
 * the vault's decision. Worst case it censors, and the agent can call pay directly.
 */
export async function POST(req: Request) {
  const { d, relayer } = server();
  if (!relayer) return fail(503, "NoRelayer", "The relayer key isn't configured.");
  if (!(await rateLimit(`relay:ip:${ipOf(req)}`, 30, 60))) return fail(429, "RateLimited", "Too many requests from your address. Wait a minute.");
  let payload;
  try {
    payload = validatePayload(await req.json());
  } catch (e) {
    return fail(400, "BadPayload", e instanceof RelayError ? e.message : "Body must be JSON.");
  }
  if (!(await rateLimit(`relay:${payloadKey(payload)}`, 20, 60))) return fail(429, "RateLimited", "This agent is sending too fast. Wait a minute.");
  try {
    return json(await relay(relayer, d, payload));
  } catch (e) {
    if (e instanceof RelayError) return fail(e.status, e.code, e.message);
    return internal(e);
  }
}
