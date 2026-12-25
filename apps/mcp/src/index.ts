/**
 * @module @recurrsive/mcp
 *
 * MCP (Model Context Protocol) server for Recurrsive.
 *
 * Exposes Recurrsive's analysis to AI coding assistants through the Model
 * Context Protocol, over stdio.
 *
 * ## Quick Start
 *
 * ```json
 * // In your MCP client configuration (e.g. Claude Desktop), after `pnpm build`:
 * {
 *   "mcpServers": {
 *     "recurrsive": {
 *       "command": "node",
 *       "args": ["/path/to/Recurrsive/apps/mcp/dist/bin.js"]
 *     }
 *   }
 * }
 * ```
 *
 * The server-backed tools ask the server `recurrsive login` signed in to on
 * this computer, as whoever did.
 *
 * ## Programmatic Usage
 *
 * ```ts
 * import { createServer, startServer } from '@recurrsive/mcp';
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
