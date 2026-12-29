/**
 * @module mcp
 *
 * MCP (Model Context Protocol) server for the product.
 *
 * Exposes the product's analysis to AI coding assistants through the Model
 * Context Protocol, over stdio.
 *
 * ## Quick Start
 *
 * ```json
 * // In your MCP client configuration (e.g. Claude Desktop), after `pnpm build`:
 * {
 *   "mcpServers": {
 *     "<product>": {
 *       "command": "node",
 *       "args": ["/path/to/the/checkout/apps/mcp/dist/bin.js"]
 *     }
 *   }
 * }
 * ```
 *
 * The server-backed tools ask the server `login` signed in to on
 * this computer, as whoever did.
 *
 * ## Programmatic Usage
 *
 * ```ts
 * import { createServer, startServer } from '#mcp';
 *
 * // Option 1: Start on stdio (for MCP clients)
 * startServer();
 *
 * // Option 2: Create server for custom transport
 * const server = createServer();
 * ```
 *
 * @packageDocumentation
 */

export { createServer, startServer } from './server.js';
