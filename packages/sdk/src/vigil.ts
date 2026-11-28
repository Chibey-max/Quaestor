import type { Account, Address, Hex } from "viem";
import { receiveWithAuthorizationTypes, tusd8Domain, type Deployment } from "@quaestor/aevum";
import type { QuaestorAgent } from "./agent.ts";

/** The 402 answer from POST /v1/scan (x402 v2 style, with two payment schemes). */
export interface ScanQuote {
  x402Version: 2;
  scanId: Hex;
  price: string;
  checkout: Address;
  asset: Address;
  chainId: number;
  accepts: Array<{
    scheme: "eip3009-authorize-capture" | "quaestor-hold";
    network: string;
    asset: Address;
    payTo: Address;
    amount: string;
    maxTimeoutSeconds: number;
    extra: Record<string, string>;
  }>;
}

export interface ScanRequest {
  target?: Address;
  source?: string;
  /** Bind pasted source to a deployed address (optional). */
  boundTo?: Address;
}

export const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");
export const unb64 = <T>(s: string): T => JSON.parse(Buffer.from(s, "base64").toString("utf8")) as T;

export class VigilClient {
  constructor(readonly baseUrl: string) {}

  async quote(req: ScanRequest): Promise<ScanQuote> {
    const res = await fetch(`${this.baseUrl}/v1/scan`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
    });
    if (res.status !== 402) throw new Error(`Expected 402 from Vigil, got ${res.status}: ${await res.text()}`);
    return (await res.json()) as ScanQuote;
  }

  /** Retry the scan with a payment. Returns the report (or a failure that says "you were not charged"). */
  async submit(req: ScanRequest, payment: Record<string, unknown>, opts: { async?: boolean } = {}) {
    const res = await fetch(`${this.baseUrl}/v1/scan${opts.async ? "?async=1" : ""}`, {
      method: "POST",
      headers: { "content-type": "application/json", "PAYMENT-SIGNATURE": b64(payment) },
      body: JSON.stringify(req),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body };
  }

  async scanStatus(scanId: Hex) {
    const res = await fetch(`${this.baseUrl}/v1/scans/${scanId}`);
    return (await res.json()) as Record<string, unknown>;
  }

  async report(hash: Hex) {
    const res = await fetch(`${this.baseUrl}/v1/reports/${hash}`);
    if (!res.ok) throw new Error(`Report not found (${res.status})`);
    return (await res.json()) as Record<string, unknown>;
  }

  /**
   * A person pays: sign an EIP-3009 ReceiveWithAuthorization to VigilCheckout, valid 15 minutes, nonce bound to
   * the scan id. Nothing moves until the rating is on-chain; a failed scan never submits the signature.
   */
  async scanAsPerson(account: Account, d: Deployment, req: ScanRequest) {
    const q = await this.quote(req);
    const offer = q.accepts.find((a) => a.scheme === "eip3009-authorize-capture");
    if (!offer) throw new Error("Vigil did not offer the EIP-3009 scheme");
    const now = Math.floor(Date.now() / 1000);
    const authorization = {
      from: account.address,
      to: offer.payTo,
      value: BigInt(offer.amount),
      validAfter: 0n,
      validBefore: BigInt(now + offer.maxTimeoutSeconds),
      nonce: offer.extra.nonce as Hex,
    };
    const signature = await account.signTypedData!({
      domain: tusd8Domain(d.chainId, d.tusd8),
      types: receiveWithAuthorizationTypes,
      primaryType: "ReceiveWithAuthorization",
      message: authorization,
    } as never);
    return this.submit(req, {
      scheme: "eip3009-authorize-capture",
      scanId: q.scanId,
      authorization: {
        ...authorization,
        value: authorization.value.toString(),
        validAfter: "0",
        validBefore: authorization.validBefore.toString(),
      },
      signature,
    });
  }

  /** An agent pays from its own budget: a Quaestor hold with VigilCheckout as merchant and ref = scanId. */
  async scanAsAgent(agent: QuaestorAgent, req: ScanRequest) {
    const q = await this.quote(req);
    const offer = q.accepts.find((a) => a.scheme === "quaestor-hold");
    if (!offer) throw new Error("Vigil did not offer the Quaestor hold scheme");
    const hold = await agent.hold(offer.payTo, BigInt(offer.amount), q.scanId, offer.maxTimeoutSeconds);
    if (hold.decision !== "Paid" || hold.holdId === undefined) {
      return { status: 402, body: { ok: false, stage: "payment", reason: hold.reason, message: hold.message, charged: false } };
    }
    return this.submit(req, {
      scheme: "quaestor-hold",
      scanId: q.scanId,
      sessionId: agent.opts.sessionId.toString(),
      holdId: hold.holdId.toString(),
      holdTx: hold.txHash,
    });
  }
}
