import { keccak256, toBytes } from "viem";
import type { Report } from "./types.ts";

/** Canonical JSON: keys sorted at every level, no whitespace. reportHash = keccak256(canonical). */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

/** The hash covers the analysis, not the tx hashes added after publishing. */
export function reportHash(r: Report): `0x${string}` {
  const { txRating: _a, txCapture: _b, ...core } = r;
  return keccak256(toBytes(canonicalJson(core)));
}
