import "server-only";
import { jsonSafe } from "@quaestor/sdk";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(jsonSafe(body)), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

export const fail = (status: number, code: string, message: string) => json({ ok: false, code, message }, status);

/** Plain-language fallback for anything unexpected; never leak stack traces or keys. */
export function internal(e: unknown) {
  console.error(e);
  return fail(500, "Internal", "Something went wrong on our side. Nothing was charged; try again.");
}
