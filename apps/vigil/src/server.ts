import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { bodyLimit } from "hono/body-limit";
import { isAddress, type Address } from "viem";
import { createReader, jsonSafe } from "@quaestor/sdk";
import { VigilError, normalizeInput, type VigilService } from "./service.ts";
import type { RateLimiter } from "./store.ts";
import type { Payment } from "./payments.ts";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(jsonSafe(o))).toString("base64");

function clientIp(c: { req: { header: (n: string) => string | undefined } }): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || "local";
}

export function createApp(svc: VigilService, limiter: RateLimiter, opts: { corsOrigin: string; rateLimitPerMin: number; freeAnalyze?: boolean }) {
  const app = new Hono();
  app.use("*", cors({ origin: opts.corsOrigin, exposeHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE"], allowHeaders: ["content-type", "PAYMENT-SIGNATURE", "X-PAYMENT"] }));
  app.use("/v1/sources", bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ ok: false, code: "TooLarge", message: "Sources are larger than 1 MB." }, 413) }));
  app.use("/v1/scan", bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ ok: false, code: "TooLarge", message: "Request body is larger than 256 KB." }, 413) }));

  app.onError((err, c) => {
    if (err instanceof VigilError) return c.json({ ok: false, code: err.code, message: err.message }, err.status as never);
    console.error(err);
    return c.json({ ok: false, code: "Internal", message: "Something went wrong on our side. You were not charged." }, 500);
  });

  app.get("/health", (c) => c.json({ ok: true, service: "vigil", chainId: svc.deps.d.chainId, scanner: svc.deps.scanner?.address ?? null, llm: svc.deps.llm ? svc.deps.llm.model : null, price: svc.deps.price.toString() }));

  /**
   * x402 flow. No payment header: 402 with the price, VigilCheckout and a scan id.
   * With PAYMENT-SIGNATURE (base64 JSON): verify off-chain, run, rate on-chain, then capture.
   */
  app.post("/v1/scan", async (c) => {
    if (!(await limiter.hit(`scan:${clientIp(c)}`, opts.rateLimitPerMin, 60))) {
      return c.json({ ok: false, code: "RateLimited", message: "Too many scans from your address. Try again in a minute." }, 429);
    }
    const body = await c.req.json().catch(() => ({}));
    const input = normalizeInput(body);
    const header = c.req.header("PAYMENT-SIGNATURE") ?? c.req.header("X-PAYMENT");
    if (!header) {
      const q = await svc.quote(input);
      c.header("PAYMENT-REQUIRED", b64(q));
      return c.json(q, 402);
    }
    let payment: Payment;
    try {
      payment = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Payment;
    } catch {
      throw new VigilError("PAYMENT-SIGNATURE must be base64 JSON.", 400, "BadPayment");
    }
    const asyncMode = c.req.query("async") === "1";
    const res = await svc.pay(input, payment, { async: asyncMode });
    if ("status" in res && res.status === "running") return c.json(jsonSafe(res) as object, 202);
    const r = res as { ok: boolean; charged: boolean; report?: { txCapture?: string } };
    c.header("PAYMENT-RESPONSE", b64({ success: r.ok && r.charged, transaction: r.report?.txCapture ?? null, network: `eip155:${svc.deps.d.chainId}` }));
    return c.json(jsonSafe(res) as object, r.ok ? 200 : 422);
  });

  /** Free: verify source for a deployed contract by recompiling it (Aevum's explorer can't verify yet). */
  app.post("/v1/sources", async (c) => {
    if (!(await limiter.hit(`sources:${clientIp(c)}`, 10, 60))) return c.json({ ok: false, code: "RateLimited", message: "Too many verifications. Wait a minute." }, 429);
    return c.json(jsonSafe(await svc.submitSource(await c.req.json())) as object);
  });

  app.get("/v1/scans/:id", async (c) => c.json(jsonSafe(await svc.status(c.req.param("id"))) as object));

  /** Stage progress for the UI: fetch, sanitize, checks, ai-review, publish, done / failed. */
  app.get("/v1/scans/:id/events", async (c) => {
    const id = c.req.param("id");
    const first = await svc.status(id);
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "scan", data: JSON.stringify(jsonSafe(first)) });
      if (first.status === "done" || first.status === "failed") return;
      await new Promise<void>((resolve) => {
        const off = svc.subscribe(id, async (r) => {
          await stream.writeSSE({ event: "scan", data: JSON.stringify(jsonSafe(r)) });
          if (r.status === "done" || r.status === "failed") {
            off();
            resolve();
          }
        });
        stream.onAbort(() => {
          off();
          resolve();
        });
        setTimeout(() => {
          off();
          resolve();
        }, 5 * 60_000);
      });
    });
  });

  app.get("/v1/reports/:hash", async (c) => c.json(jsonSafe(await svc.report(c.req.param("hash"))) as object));

  app.get("/v1/registry", async (c) => c.json(jsonSafe({ ok: true, ratings: await svc.registry() }) as object));

  app.get("/v1/rating/:address", async (c) => {
    const a = c.req.param("address");
    if (!isAddress(a)) throw new VigilError("Not an address.", 400, "BadInput");
    const r = await createReader(svc.deps.client, svc.deps.d).rating(a as Address);
    const report = r.reportHash !== "0x0000000000000000000000000000000000000000000000000000000000000000" ? await svc.deps.store.getReport(r.reportHash).catch(() => undefined) : undefined;
    return c.json(jsonSafe({ ok: true, address: a, ...r, report }) as object);
  });

  /** Free analysis with no on-chain effect. Off by default (it would undercut the paid scan). */
  app.post("/v1/analyze", async (c) => {
    if (!opts.freeAnalyze) throw new VigilError("Free analysis is disabled on this server.", 403, "Disabled");
    if (!(await limiter.hit(`analyze:${clientIp(c)}`, 5, 60))) return c.json({ ok: false, code: "RateLimited", message: "Slow down." }, 429);
    const r = await svc.analyze(normalizeInput(await c.req.json().catch(() => ({}))));
    return c.json(jsonSafe({ ok: r.ok, reportHash: r.reportHash, report: r.report }) as object);
  });

  return app;
}
