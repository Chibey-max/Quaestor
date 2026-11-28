import { formatUnits, parseUnits } from "viem";
import { TUSD8_DECIMALS } from "./chain.ts";

/** "0.05" -> 50000n */
export const parseUsd = (v: string | number): bigint => parseUnits(String(v), TUSD8_DECIMALS);
/** 50000n -> "0.05" */
export const formatUsd = (v: bigint | number): string => formatUnits(BigInt(v), TUSD8_DECIMALS);
/** 50000n -> "0.05 tUSD8" */
export const fmtUsd = (v: bigint | number): string => `${formatUsd(v)} tUSD8`;
