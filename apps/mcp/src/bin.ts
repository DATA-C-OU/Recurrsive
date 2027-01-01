#!/usr/bin/env node

/**
 * @module mcp/bin
 *
 * CLI entry point for the MCP server.
 *
 * Starts the MCP server on a stdio transport for communication with
 * AI coding assistants.
 *
 * @packageDocumentation
 */

import { startServer } from './server.js';

startServer();
