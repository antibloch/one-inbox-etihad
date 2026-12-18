import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { database, lookup, lookupQuery, lookupTools } from "./db";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the seeded PostgreSQL instance.");
  const server = new McpServer({ name: "one-inbox-lookups", version: "1.0.0" });
  for (const [name, { description }] of Object.entries(lookupTools)) {
    server.registerTool(name, { description, inputSchema: { query: lookupQuery } }, async ({ query }) => {
      const result = await lookup(name, query);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    });
  }
  server.server.onclose = () => { void database.end(); };
  await server.connect(new StdioServerTransport());
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
