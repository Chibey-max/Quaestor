import { publicConfig } from "@/server/env";
import { json } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public deployment info (addresses only). The MCP server and the UI bootstrap from this. */
export async function GET() {
  return json(publicConfig());
}
