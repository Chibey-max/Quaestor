import { serve } from "@hono/node-server";
import { privateKeyToAccount } from "viem/accounts";
import { deploymentFromEnv, publicClientFor, walletClientFor, TxSender } from "@quaestor/aevum";
import { config, llmConfigFromEnv } from "./config.ts";
import { VigilService } from "./service.ts";
import { createApp } from "./server.ts";
import { createRateLimiter, createStore } from "./store.ts";
import { startJobs } from "./jobs.ts";

async function main() {
  const d = deploymentFromEnv();
  const client = publicClientFor(d);
  const key = process.env.SCANNER_PRIVATE_KEY as `0x${string}` | undefined;
  const scanner = key ? new TxSender(client, walletClientFor(d, privateKeyToAccount(key)), privateKeyToAccount(key)) : null;
  const llm = llmConfigFromEnv();
  const svc = new VigilService({
    d,
    client,
    scanner,
    store: await createStore(),
    llm,
    blockscoutApi: config.blockscoutApi,
    price: config.scanPrice,
    quoteTtlSec: config.quoteTtlSec,
    cacheByCodehash: process.env.VIGIL_CACHE_BY_CODEHASH === "true",
  });
  const app = createApp(svc, await createRateLimiter(), {
    corsOrigin: config.corsOrigin,
    rateLimitPerMin: config.rateLimitPerMin,
    freeAnalyze: process.env.VIGIL_FREE_ANALYZE === "true",
  });
  serve({ fetch: app.fetch, port: config.port });
  console.log(`vigil listening on :${config.port} (chain ${d.chainId}, scanner ${scanner?.address ?? "none"}, llm ${llm?.model ?? "off"})`);
  startJobs(d, client);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
