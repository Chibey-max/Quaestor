import { keccak256, toBytes, type Address, type PublicClient } from "viem";
import type { Fetched, ScanInput } from "./types.ts";

export const MAX_SOURCE_BYTES = 200_000;

/**
 * Only two outbound destinations: the configured RPC and the configured Blockscout API. No user-supplied
 * URLs, so no server-side request forgery.
 */
export async function fetchTarget(
  input: ScanInput,
  deps: { client: PublicClient; blockscoutApi?: string; verifiedSource?: (codehash: `0x${string}`) => Promise<{ source: string; contractName: string } | undefined> },
): Promise<Fetched> {
  if (input.source !== undefined) {
    if (Buffer.byteLength(input.source) > MAX_SOURCE_BYTES) throw new Error("Source is larger than 200 KB");
    const bound = input.boundTo;
    if (bound) {
      const code = await deps.client.getCode({ address: bound });
      if (!code || code === "0x") throw new Error("The bound address has no contract code");
      return { target: bound, bytecode: code, codehash: keccak256(code), source: input.source, sourceFrom: "pasted" };
    }
    return { source: input.source, sourceFrom: "pasted", codehash: keccak256(toBytes(input.source.normalize("NFKC"))) };
  }
  if (!input.target) throw new Error("Give an address or paste source");
  const code = await deps.client.getCode({ address: input.target });
  if (!code || code === "0x") throw new Error("That address has no contract code (it's a wallet, and wallets need no scan)");
  const out: Fetched = { target: input.target, bytecode: code, codehash: keccak256(code), sourceFrom: "none" };
  const own = await deps.verifiedSource?.(out.codehash!).catch(() => undefined);
  if (own) {
    out.source = own.source;
    out.contractName = own.contractName;
    out.sourceFrom = "verified";
    return out;
  }
  if (deps.blockscoutApi) {
    const src = await fetchVerifiedSource(deps.blockscoutApi, input.target).catch(() => null);
    if (src) {
      out.source = src.source;
      out.contractName = src.name;
      out.sourceFrom = "explorer";
    }
  }
  return out;
}

/** Blockscout's Etherscan-compatible getsourcecode. Multi-file JSON inputs are flattened. */
export async function fetchVerifiedSource(api: string, address: Address): Promise<{ source: string; name: string } | null> {
  const url = new URL(api);
  url.searchParams.set("module", "contract");
  url.searchParams.set("action", "getsourcecode");
  url.searchParams.set("address", address);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const j = (await res.json()) as { result?: { SourceCode?: string; ContractName?: string }[] };
    const r = j.result?.[0];
    let src = r?.SourceCode?.trim();
    if (!src) return null;
    if (src.startsWith("{")) {
      const json = JSON.parse(src.startsWith("{{") ? src.slice(1, -1) : src) as { sources?: Record<string, { content: string }> } & Record<string, { content: string }>;
      const files = json.sources ?? json;
      src = Object.entries(files)
        .map(([name, f]) => `// ---- ${name}\n${f.content}`)
        .join("\n\n");
    }
    if (Buffer.byteLength(src) > MAX_SOURCE_BYTES) src = src.slice(0, MAX_SOURCE_BYTES);
    return { source: src, name: r?.ContractName ?? "" };
  } finally {
    clearTimeout(t);
  }
}
