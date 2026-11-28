#!/usr/bin/env -S npx tsx
/**
 * Quaestor MCP server: the same tools Scout uses, for any MCP client (Claude, Cursor, agent frameworks).
 * The host only ever holds the session key: never the owner key, never gas.
 *
 *   stdio:  tsx apps/agent/src/mcp.ts
 *   HTTP:   tsx apps/agent/src/mcp.ts --http   (streamable HTTP on MCP_PORT, default 8788, path /mcp)
 */
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { agentFromEnv } from "./context.ts";
import { runTool, TOOL_DEFS, type ToolContext } from "./tools.ts";

function buildServer(ctx: ToolContext) {
  const server = new McpServer({ name: "quaestor", version: "0.1.0" });
  for (const def of TOOL_DEFS) {
    const shape: Record<string, z.ZodTypeAny> = {};
    for (const [k, v] of Object.entries(def.parameters.properties)) {
      const base = v.enum ? z.enum(v.enum as [string, ...string[]]) : z.string();
      shape[k] = (def.parameters.required.includes(k) ? base : base.optional()).describe(v.description);
    }
    server.registerTool(def.name, { description: def.description, inputSchema: shape }, async (args: Record<string, unknown>) => {
      const r = await runTool(ctx, def.name, args);
      return {
        content: [{ type: "text" as const, text: `${r.summary}\n${JSON.stringify({ data: r.data, txs: r.txs })}` }],
        isError: !r.ok && String(r.summary).startsWith("Error"),
      };
    });
  }
  return server;
}

async function main() {
  const { agent, vigil, shopBaseUrl } = await agentFromEnv();
  const ctx: ToolContext = { agent, vigil, shopBaseUrl };
  if (process.argv.includes("--http")) {
    const port = Number(process.env.MCP_PORT ?? 8788);
    createServer(async (req, res) => {
      if (req.url !== "/mcp") {
        res.writeHead(404).end();
        return;
      }
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        // Stateless: a fresh server and transport per request.
        const server = buildServer(ctx);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on("close", () => {
          void transport.close();
          void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, body ? JSON.parse(body) : undefined);
      });
    }).listen(port, () => console.error(`quaestor mcp (http) on :${port}/mcp`));
  } else {
    await buildServer(ctx).connect(new StdioServerTransport());
    console.error("quaestor mcp (stdio) ready");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
