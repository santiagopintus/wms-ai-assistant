import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createPool } from "./lib/db.js";
import { logger } from "./lib/log.js";
import { createServer } from "./server.js";

// stdout is the protocol channel in stdio mode — log to stderr only.
const server = createServer(createPool());
await server.connect(new StdioServerTransport());
logger.info("wms-mcp running on stdio");
