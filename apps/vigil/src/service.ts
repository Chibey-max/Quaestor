import { keccak256, toBytes, toHex, isAddress, type Address, type Hex, type PublicClient } from "viem";
import { getLogsChunked, vigilRegistryAbi, severityName, flagNames, shortError, type Deployment, type TxSender } from "@quaestor/aevum";
import { decodeLogs } from "@quaestor/sdk";
import { runPipeline, canonicalJson, type Report, type ScanInput, type Stage, type PipelineResult } from "./pipeline/index.ts";
import type { LlmConfig } from "./pipeline/llm.ts";
import { nonceForScan, verifyAgentPayment, verifyPersonPayment, type Payment } from "./payments.ts";
import { captureFee, publishRating, voidAgentScan } from "./publish.ts";
import type { ScanRecord, Store } from "./store.ts";
import { verifySource, type VerifyRequest } from "./verify.ts";

export class VigilError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export interface ServiceDeps {
  d: Deployment;
  client: PublicClient;
  scanner: TxSender | null;
  store: Store;
  llm: LlmConfig | null;
  blockscoutApi?: string;
  price: bigint;
  quoteTtlSec: number;
  /** Reuse a previous analysis of the same code hash (keeps demo day working if the LLM is down). */
  cacheByCodehash?: boolean;
}

export function normalizeInput(raw: unknown): ScanInput {
  const x = (raw ?? {}) as Record<string, unknown>;
  const out: ScanInput = {};
  if (typeof x.target === "string" && x.target) {
    if (!isAddress(x.target)) throw new VigilError("That isn't a valid address.", 400, "BadInput");
    out.target = x.target.toLowerCase() as Address;
  }
  if (typeof x.source === "string" && x.source.trim()) {
    if (Buffer.byteLength(x.source) > 200_000) throw new VigilError("Source is larger than 200 KB.", 413, "TooLarge");
    out.source = x.source;
    delete out.target;
  }
  if (typeof x.boundTo === "string" && x.boundTo && out.source) {
    if (!isAddress(x.boundTo)) throw new VigilError("boundTo isn't a valid address.", 400, "BadInput");
    out.boundTo = x.boundTo.toLowerCase() as Address;
  }
  if (!out.target && !out.source) throw new VigilError("Give a contract address or paste Solidity source.", 400, "BadInput");
  return out;
}

export const inputHash = (i: ScanInput): Hex => keccak256(toBytes(canonicalJson(i)));

export class VigilService {
  private listeners = new Map<string, Set<(r: ScanRecord) => void>>();
  private registryCache: { lastBlock: bigint; rows: Map<string, Record<string, unknown>> } = { lastBlock: 0n, rows: new Map() };

  constructor(readonly deps: ServiceDeps) {
    this.registryCache.lastBlock = deps.d.deployBlock > 0n ? deps.d.deployBlock - 1n : 0n;
  }

  /** The 402 answer: price, where to pay, and a scan id bound to this exact input. */
  async quote(input: ScanInput) {
    const { d, price, quoteTtlSec } = this.deps;
    const scanId = keccak256(toBytes(`${inputHash(input)}:${toHex(crypto.getRandomValues(new Uint8Array(16)))}`));
    const now = Math.floor(Date.now() / 1000);
    const rec: ScanRecord = { scanId, input, inputHash: inputHash(input), createdAt: now, expiresAt: now + quoteTtlSec, status: "quoted" };
    await this.deps.store.putScan(rec);
    const network = `eip155:${d.chainId}`;
    return {
      x402Version: 2 as const,
      error: "Payment required: a Vigil scan costs this much, charged only if the scan succeeds.",
      scanId,
      price: price.toString(),
      checkout: d.vigilCheckout,
      asset: d.tusd8,
      chainId: d.chainId,
      expiresAt: rec.expiresAt,
      accepts: [
        {
          scheme: "eip3009-authorize-capture" as const,
          network,
          asset: d.tusd8,
          payTo: d.vigilCheckout,
          amount: price.toString(),
          maxTimeoutSeconds: quoteTtlSec,
          extra: { scanId, nonce: nonceForScan(scanId), name: "tUSD8", version: "2", primaryType: "ReceiveWithAuthorization" },
        },
        {
          scheme: "quaestor-hold" as const,
          network,
          asset: d.tusd8,
          payTo: d.vigilCheckout,
          amount: price.toString(),
          maxTimeoutSeconds: quoteTtlSec,
          extra: { scanId, ref: scanId, vault: d.vault },
        },
      ],
    };
  }

  /** Verify payment off-chain, then run. In async mode returns right away and the caller polls status(). */
  async pay(input: ScanInput, payment: Payment, opts: { async?: boolean } = {}) {
    const rec = await this.deps.store.getScan(payment.scanId);
    if (!rec) throw new VigilError("Unknown scan id. Request a new quote.", 404, "UnknownScan");
    if (rec.inputHash !== inputHash(input)) throw new VigilError("This payment is for a different scan input.", 409, "InputMismatch");
    if (rec.status !== "quoted") throw new VigilError(`This scan is already ${rec.status}.`, 409, "AlreadyUsed");
    if (Math.floor(Date.now() / 1000) > rec.expiresAt) throw new VigilError("The quote expired. Request a new one.", 410, "QuoteExpired");
    if (!this.deps.scanner) throw new VigilError("Scanner key not configured; paid scans are disabled.", 503, "NoScanner");

    const err =
      payment.scheme === "eip3009-authorize-capture"
        ? await verifyPersonPayment(this.deps.client, this.deps.d, payment, this.deps.price)
        : payment.scheme === "quaestor-hold"
          ? await verifyAgentPayment(this.deps.client, this.deps.d, payment, this.deps.price)
          : "Unknown payment scheme";
    if (err) throw new VigilError(err, 402, "PaymentInvalid");

    await this.update(rec.scanId, {
      status: "running",
      stage: "fetch",
      scheme: payment.scheme,
      payer: payment.scheme === "eip3009-authorize-capture" ? payment.authorization.from : undefined,
      holdId: payment.scheme === "quaestor-hold" ? payment.holdId : undefined,
      sessionId: payment.scheme === "quaestor-hold" ? payment.sessionId : undefined,
    });
    const job = this.execute(rec.scanId, input, payment);
    if (opts.async) {
      job.catch(() => undefined);
      return { scanId: rec.scanId, status: "running" as const };
    }
    return job;
  }

  /** Free analysis without on-chain effects (CLI, tests, red-team). */
  async analyze(input: ScanInput, onStage?: (s: Stage) => void): Promise<PipelineResult> {
    return runPipeline(input, {
      client: this.deps.client,
      blockscoutApi: this.deps.blockscoutApi,
      verifiedSource: (h) => this.deps.store.getSource(h),
      llm: this.deps.llm,
      chainId: this.deps.d.chainId,
      onStage,
    });
  }

  private async cached(input: ScanInput): Promise<PipelineResult | null> {
    if (!this.deps.cacheByCodehash) return null;
    let codehash: Hex | undefined;
    if (input.target) {
      const code = await this.deps.client.getCode({ address: input.target });
      if (code && code !== "0x") codehash = keccak256(code);
    }
    if (!codehash) return null;
    for (const { hash, report } of await this.deps.store.listReports(500)) {
      if (report.codehash.toLowerCase() === codehash.toLowerCase() && report.llmStatus !== "failed") {
        const { severity, flags } = report;
        const sevNum = { Low: 1, Medium: 2, High: 3, Critical: 4 }[severity];
        return {
          ok: true,
          report: { ...report, txRating: undefined, txCapture: undefined },
          reportHash: hash as Hex,
          fetched: { target: input.target, codehash, sourceFrom: report.sourceFrom },
          onchain: { severity: sevNum, flags },
        };
      }
    }
    return null;
  }

  private async execute(scanId: Hex, input: ScanInput, payment: Payment) {
    const scanner = this.deps.scanner!;
    const d = this.deps.d;
    let result: PipelineResult;
    try {
      result =
        (await this.cached(input)) ??
        (await this.analyze(input, (s) => {
          void this.update(scanId, { stage: s });
        }));
    } catch (e) {
      return this.fail(scanId, payment, shortError(e));
    }
    if (!result.ok) {
      await this.deps.store.putReport(result.reportHash, result.report);
      return this.fail(scanId, payment, result.error ?? "Scan failed", result.report);
    }

    await this.update(scanId, { stage: "publish" });
    let published;
    try {
      published = await publishRating(scanner, d, result);
    } catch (e) {
      return this.fail(scanId, payment, `Could not post the rating: ${shortError(e)}`, result.report);
    }
    let txCapture: Hex | undefined;
    try {
      txCapture = await captureFee(scanner, d, payment, published.codehash);
    } catch (e) {
      // The rating is public either way; if capture fails the payer simply isn't charged.
      if (payment.scheme === "quaestor-hold") await voidAgentScan(scanner, d, payment.holdId).catch(() => undefined);
      const report = { ...result.report, txRating: published.txRating };
      await this.deps.store.putReport(result.reportHash, report);
      await this.update(scanId, { status: "done", stage: "done", reportHash: result.reportHash, severity: report.severity, txRating: published.txRating, charged: false, error: `Fee capture failed (${shortError(e)}); you were not charged.` });
      return { ok: true, charged: false, scanId, reportHash: result.reportHash, downgradePending: published.downgradePending, report };
    }
    const report: Report = { ...result.report, txRating: published.txRating, txCapture };
    await this.deps.store.putReport(result.reportHash, report);
    await this.update(scanId, {
      status: "done",
      stage: "done",
      reportHash: result.reportHash,
      severity: report.severity,
      txRating: published.txRating,
      txCapture,
      charged: true,
    });
    return { ok: true, charged: true, scanId, reportHash: result.reportHash, downgradePending: published.downgradePending, report };
  }

  private async fail(scanId: Hex, payment: Payment, error: string, report?: Report) {
    let txVoid: string | undefined;
    if (payment.scheme === "quaestor-hold" && this.deps.scanner) {
      txVoid = await voidAgentScan(this.deps.scanner, this.deps.d, payment.holdId).catch(() => undefined);
    }
    await this.update(scanId, { status: "failed", stage: "failed", error, charged: false, txVoid, severity: report?.severity });
    return { ok: false, charged: false, scanId, error, message: "The scan failed. You were not charged.", txVoid, report };
  }

  private async update(scanId: Hex, patch: Partial<ScanRecord>) {
    const r = await this.deps.store.updateScan(scanId, patch);
    if (r) for (const l of this.listeners.get(scanId.toLowerCase()) ?? []) l(r);
    return r;
  }

  subscribe(scanId: string, fn: (r: ScanRecord) => void): () => void {
    const k = scanId.toLowerCase();
    if (!this.listeners.has(k)) this.listeners.set(k, new Set());
    this.listeners.get(k)!.add(fn);
    return () => this.listeners.get(k)?.delete(fn);
  }

  async status(scanId: string) {
    const r = await this.deps.store.getScan(scanId);
    if (!r) throw new VigilError("Unknown scan id.", 404, "UnknownScan");
    const report = r.reportHash ? await this.deps.store.getReport(r.reportHash) : undefined;
    return { ...r, report };
  }

  async report(hash: string) {
    const r = await this.deps.store.getReport(hash);
    if (!r) throw new VigilError("No report with that hash.", 404, "NotFound");
    return r;
  }

  /** Verify source by recompiling and matching deployed bytecode; later scans of that code use it. */
  async submitSource(req: VerifyRequest) {
    if (!req || !isAddress(req.address) || !req.sources || typeof req.contractName !== "string") throw new VigilError("Need address, sources and contractName.", 400, "BadInput");
    try {
      const v = await verifySource(this.deps.client, req);
      await this.deps.store.putSource(v);
      return { ok: true, verified: true, codehash: v.codehash, contractName: v.contractName, compilerVersion: v.compilerVersion, settings: v.settings };
    } catch (e) {
      throw new VigilError(String((e as Error).message ?? e), 422, "NotVerified");
    }
  }

  /** Every rated contract, read from Rated events in 1,000-block chunks (incrementally cached). */
  async registry() {
    const d = this.deps.d;
    const head = await this.deps.client.getBlockNumber();
    const from = this.registryCache.lastBlock + 1n;
    if (from <= head) {
      const logs = await getLogsChunked(this.deps.client, {
        address: d.vigilRegistry,
        events: vigilRegistryAbi.filter((x) => x.type === "event") as never,
        fromBlock: from,
        toBlock: head,
      });
      for (const e of decodeLogs(logs)) {
        if (e.name !== "Rated") continue;
        const a = e.args as { codehash: Hex; target: Address; severity: number; flags: number; reportHash: Hex; scanner: Address };
        this.registryCache.rows.set(a.codehash.toLowerCase(), {
          codehash: a.codehash,
          target: a.target === "0x0000000000000000000000000000000000000000" ? (this.registryCache.rows.get(a.codehash.toLowerCase())?.target ?? null) : a.target,
          severity: severityName(a.severity),
          flags: flagNames(Number(a.flags)),
          reportHash: a.reportHash,
          reportUrl: `/v1/reports/${a.reportHash}`,
          scanner: a.scanner,
          txHash: e.txHash,
          blockNumber: e.blockNumber?.toString(),
        });
      }
      this.registryCache.lastBlock = head;
    }
    return [...this.registryCache.rows.values()].reverse();
  }
}
