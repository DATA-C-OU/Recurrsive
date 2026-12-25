/**
 * The one address an agent is given: the dashboard's, with `/mcp` after it.
 * The server beside it is what answers.
 */

import type { NextRequest } from 'next/server';
import { passOnForAgents } from '@/lib/server/pass-on';

const handler = (request: NextRequest) => passOnForAgents(request, '/mcp');

export const POST = handler;
export const GET = handler;
export const DELETE = handler;
