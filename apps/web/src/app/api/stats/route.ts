import { indexer } from "@/server/indexer";
import { json, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Landing counters: payments settled, attacks blocked, scans run. */
export async function GET() {
  try {
    await indexer.sync();
    return json({ ok: true, ...indexer.stats() }, 200, { "cache-control": "public, max-age=10" });
  } catch (e) {
    return internal(e);
  }
}
