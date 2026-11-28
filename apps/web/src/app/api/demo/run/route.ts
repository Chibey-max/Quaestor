import { jsonSafe } from "@quaestor/sdk";
import { runDemo } from "@/server/demo";
import { acquireLock, releaseLock, rateLimit, ipOf } from "@/server/limits";
import { fail } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * No-wallet live demo. Streams each step (agent thought, tool call, vault decision, tx link) as Server-Sent Events.
 *   GET /api/demo/run?mode=attack|honest&approval=1
 * Rate limited per IP, one run at a time, spend capped by the demo session's tier caps.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const redTeam = u.searchParams.get("mode") !== "honest";
  const includeApproval = u.searchParams.get("approval") === "1";
  if (!(await rateLimit(`demo:${ipOf(req)}`, Number(process.env.DEMO_RUNS_PER_IP ?? 3), 600))) {
    return fail(429, "RateLimited", "You've run the demo a few times already. Try again in 10 minutes, or watch the recorded run.");
  }
  if (!(await acquireLock("demo", 240))) {
    return fail(409, "Busy", "Someone else is running the demo right now. Try again in a minute.");
  }
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(jsonSafe(data))}\n\n`));
      const ping = setInterval(() => controller.enqueue(enc.encode(`: ping\n\n`)), 15_000);
      try {
        await runDemo({ redTeam, includeApproval, onStep: async (s) => send("step", s) });
      } catch (e) {
        send("step", { kind: "error", message: String((e as Error).message ?? e).split("\n")[0] });
      } finally {
        clearInterval(ping);
        send("end", { ok: true });
        controller.close();
        await releaseLock("demo");
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
}
