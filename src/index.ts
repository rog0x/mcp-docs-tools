import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerJSDocGenerator } from "./tools/jsdoc-generator.js";
import { registerReadmeAnalyzer } from "./tools/readme-analyzer.js";
import { registerChangelogGenerator } from "./tools/changelog-generator.js";
import { registerApiDocGenerator } from "./tools/api-doc-generator.js";
import { registerCodeCommentAnalyzer } from "./tools/code-comment-analyzer.js";

async function main(): Promise<void> {
  const server = new McpServer({
    name: "mcp-docs-tools",
    version: "1.0.0",
  });

  // Register all documentation tools
  registerJSDocGenerator(server);
  registerReadmeAnalyzer(server);
  registerChangelogGenerator(server);
  registerApiDocGenerator(server);
  registerCodeCommentAnalyzer(server);

  // Start the server with stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error starting mcp-docs-tools:", error);
  process.exit(1);
});
