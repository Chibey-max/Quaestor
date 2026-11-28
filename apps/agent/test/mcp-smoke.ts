/** Starts the MCP server over stdio with the current env, lists tools and calls quaestor_status. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({ command: "npx", args: ["tsx", "src/mcp.ts"], env: process.env as Record<string, string>, stderr: "ignore" });
const client = new Client({ name: "smoke", version: "0.0.1" });
await client.connect(transport);
const tools = await client.listTools();
console.log(`MCP tools: ${tools.tools.map((t) => t.name).join(", ")}`);
const r = (await client.callTool({ name: "quaestor_status", arguments: {} })) as { content: { text: string }[] };
console.log(`quaestor_status → ${r.content[0]!.text.split("\n")[0]}`);
const ok = tools.tools.length === 7 && /Tier \d/.test(r.content[0]!.text);
await client.close();
console.log(ok ? "PASS  MCP server" : "FAIL  MCP server");
process.exit(ok ? 0 : 1);
