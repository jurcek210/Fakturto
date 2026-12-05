import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerDataModel } from "./dataModel.js";
import { FakturtoApi, FakturtoError } from "./fakturtoApi.js";
import { registerTools } from "./tools.js";

try {
  const api = new FakturtoApi(process.env);
  const server = new McpServer({ name: "fakturto", version: "1.0.0" });
  registerTools(server, api);
  registerDataModel(server);
  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error(error instanceof FakturtoError ? error.message : "Zagon strežnika MCP Fakturto ni uspel.");
  process.exitCode = 1;
}
