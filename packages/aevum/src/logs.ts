import type { AbiEvent, Address, Log, PublicClient } from "viem";
import { withRetry } from "./retry.ts";

/** Aevum's RPC limits eth_getLogs to 1,000 blocks per query. */
export const LOG_CHUNK = 1000n;

export interface ChunkedLogsArgs {
  address: Address | Address[];
  events?: readonly AbiEvent[];
  fromBlock: bigint;
  toBlock?: bigint;
  chunk?: bigint;
  onChunk?: (from: bigint, to: bigint, count: number) => void;
}

/**
 * Read logs in 1,000-block chunks from the deploy block. Never one big eth_getLogs.
 * Each chunk is retried with backoff (RPC hiccups are common on testnet).
 */
export async function getLogsChunked(client: PublicClient, args: ChunkedLogsArgs): Promise<Log[]> {
  const chunk = args.chunk ?? LOG_CHUNK;
  const head = args.toBlock ?? (await withRetry(() => client.getBlockNumber()));
  const out: Log[] = [];
  for (let from = args.fromBlock; from <= head; from += chunk) {
    const to = from + chunk - 1n > head ? head : from + chunk - 1n;
    const logs = await withRetry(() =>
      client.getLogs({ address: args.address, events: args.events as AbiEvent[] | undefined, fromBlock: from, toBlock: to } as never),
    );
    out.push(...(logs as Log[]));
    args.onChunk?.(from, to, (logs as Log[]).length);
  }
  return out;
}
