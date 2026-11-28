import type { Abi, Account, Address, Hash, Hex, PublicClient, TransactionReceipt, WalletClient } from "viem";
import { encodeFunctionData } from "viem";
import { isTransient, withRetry } from "./retry.ts";

export type TxStatus = "submitted" | "confirmed" | "failed";

export interface TxUpdate {
  status: TxStatus;
  hash?: Hash;
  reason?: string;
}

export interface SendArgs {
  to: Address;
  data: Hex;
  value?: bigint;
  gas?: bigint;
  onUpdate?: (u: TxUpdate) => void;
}

export interface SenderOpts {
  /** Resubmit with a higher gas price when a tx is not mined within this many ms (default 60 s). */
  stuckAfterMs?: number;
  /** Multiplier per bump, in percent (default 125). */
  bumpPercent?: bigint;
  maxBumps?: number;
  /** Extra headroom on estimated gas, percent (default 130). */
  gasHeadroomPercent?: bigint;
}

/**
 * One nonce queue per key. Sends legacy (type 0) transactions as Aevum expects, waits for each receipt before
 * the next send, and resubmits with a higher gas price (same nonce) if a tx is stuck.
 */
export class TxSender {
  private queue: Promise<unknown> = Promise.resolve();
  readonly address: Address;

  constructor(
    readonly publicClient: PublicClient,
    readonly wallet: WalletClient,
    readonly account: Account,
    readonly opts: SenderOpts = {},
  ) {
    this.address = account.address;
  }

  /** Serialize through this key's queue. */
  send(args: SendArgs): Promise<TransactionReceipt> {
    const run = this.queue.then(() => this.sendNow(args));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Encode, simulate, then send a contract call. Throws the revert (with its custom error name) on simulate. */
  async write(args: {
    address: Address;
    abi: Abi;
    functionName: string;
    args?: readonly unknown[];
    value?: bigint;
    onUpdate?: (u: TxUpdate) => void;
  }): Promise<{ receipt: TransactionReceipt; result: unknown }> {
    const { result, request } = await this.publicClient.simulateContract({
      address: args.address,
      abi: args.abi,
      functionName: args.functionName,
      args: args.args ?? [],
      account: this.account,
      value: args.value,
    } as never);
    const data = encodeFunctionData({ abi: args.abi, functionName: args.functionName, args: args.args ?? [] } as never);
    const gas = (request as { gas?: bigint }).gas;
    const receipt = await this.send({ to: args.address, data, value: args.value, gas, onUpdate: args.onUpdate });
    return { receipt, result };
  }

  private async sendNow(args: SendArgs): Promise<TransactionReceipt> {
    const pc = this.publicClient;
    const stuckAfter = this.opts.stuckAfterMs ?? 60_000;
    const bump = this.opts.bumpPercent ?? 125n;
    const maxBumps = this.opts.maxBumps ?? 3;
    const headroom = this.opts.gasHeadroomPercent ?? 130n;

    const nonce = await withRetry(() => pc.getTransactionCount({ address: this.address, blockTag: "pending" }), {
      shouldRetry: isTransient,
    });
    let gasPrice = await withRetry(() => pc.getGasPrice(), { shouldRetry: isTransient });
    const estimated =
      args.gas ??
      (await withRetry(
        () => pc.estimateGas({ account: this.account, to: args.to, data: args.data, value: args.value }),
        { shouldRetry: isTransient },
      ));
    const gas = (estimated * headroom) / 100n;

    const hashes: Hash[] = [];
    for (let attempt = 0; attempt <= maxBumps; attempt++) {
      let hash: Hash;
      try {
        hash = await this.wallet.sendTransaction({
          account: this.account,
          chain: this.wallet.chain,
          to: args.to,
          data: args.data,
          value: args.value,
          gas,
          gasPrice,
          nonce,
          type: "legacy",
        } as never);
      } catch (err) {
        // A replacement may fail because the previous one just got mined: check those first.
        const mined = await this.findMined(hashes);
        if (mined) return this.finish(mined, args);
        args.onUpdate?.({ status: "failed", reason: shortError(err) });
        throw err;
      }
      hashes.push(hash);
      args.onUpdate?.({ status: "submitted", hash });
      try {
        const receipt = await pc.waitForTransactionReceipt({ hash, timeout: stuckAfter, pollingInterval: 1_500 });
        return this.finish(receipt, args);
      } catch {
        const mined = await this.findMined(hashes);
        if (mined) return this.finish(mined, args);
        gasPrice = (gasPrice * bump) / 100n;
      }
    }
    args.onUpdate?.({ status: "failed", reason: "Transaction was not mined after several gas bumps." });
    throw new Error("Transaction stuck: not mined after gas bumps");
  }

  private async findMined(hashes: Hash[]): Promise<TransactionReceipt | undefined> {
    for (const h of hashes) {
      try {
        return await this.publicClient.getTransactionReceipt({ hash: h });
      } catch {
        /* not mined */
      }
    }
    return undefined;
  }

  private finish(receipt: TransactionReceipt, args: SendArgs): TransactionReceipt {
    if (receipt.status !== "success") {
      args.onUpdate?.({ status: "failed", hash: receipt.transactionHash, reason: "The transaction reverted on-chain." });
      throw new Error(`Transaction reverted: ${receipt.transactionHash}`);
    }
    args.onUpdate?.({ status: "confirmed", hash: receipt.transactionHash });
    return receipt;
  }
}

/** First line of a viem error, without the stack and docs links. */
export function shortError(err: unknown): string {
  const e = err as { shortMessage?: string; message?: string; cause?: { data?: { errorName?: string } } };
  const name = e?.cause?.data?.errorName;
  if (name) return name;
  return (e?.shortMessage ?? e?.message ?? String(err)).split("\n")[0]!;
}

/** The custom error name from a viem contract error, if any (e.g. "NonceUsed"). */
export function revertName(err: unknown): string | undefined {
  let cur = err as { data?: { errorName?: string }; cause?: unknown; walk?: unknown } | undefined;
  for (let i = 0; i < 6 && cur; i++) {
    const name = (cur as { data?: { errorName?: string } }).data?.errorName;
    if (name) return name;
    cur = (cur as { cause?: unknown }).cause as typeof cur;
  }
  return undefined;
}
