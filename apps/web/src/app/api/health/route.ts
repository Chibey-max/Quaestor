import { server } from "@/server/env";
import { json, internal } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { client, relayer, shops, d } = server();
    const [block, relayerGas] = await Promise.all([client.getBlockNumber(), relayer ? client.getBalance({ address: relayer.address }) : Promise.resolve(0n)]);
    return json({ ok: true, chainId: d.chainId, block, relayer: relayer?.address ?? null, relayerGas, shops: [...shops.entries()].map(([slug, s]) => ({ slug, address: s.address })) });
  } catch (e) {
    return internal(e);
  }
}
