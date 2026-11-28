import type { LlmConfig } from "./pipeline/llm.ts";

const env = process.env;

export function llmConfigFromEnv(): LlmConfig | null {
  if (!env.LLM_API_KEY || !env.LLM_BASE_URL || !env.LLM_MODEL) return null;
  return {
    baseUrl: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    model: env.LLM_MODEL,
    classifierModel: env.LLM_CLASSIFIER_MODEL || undefined,
    timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 45_000),
  };
}

export const config = {
  port: Number(env.VIGIL_PORT ?? env.PORT ?? 8787),
  chainId: Number(env.CHAIN_ID ?? 44005),
  blockscoutApi: env.BLOCKSCOUT_API_URL ?? "https://explorer-test.qday.info/api",
  scanPrice: BigInt(env.SCAN_PRICE_UNITS ?? 50_000),
  quoteTtlSec: 15 * 60,
  maxSourceBytes: 200_000,
  rateLimitPerMin: Number(env.VIGIL_RATE_LIMIT_PER_MIN ?? 20),
  dataDir: env.VIGIL_DATA_DIR ?? ".vigil-data",
  publicUrl: env.VIGIL_API_URL ?? "http://localhost:8787",
  corsOrigin: env.VIGIL_CORS_ORIGIN ?? "*",
};
