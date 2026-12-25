/** Where an agent finds out how to ask: the documents the server beside this one writes for the address it is asked at. */

import { type NextRequest, NextResponse } from 'next/server';
import { passOnForAgents } from '@/lib/server/pass-on';

const DOCUMENTS = new Set(['oauth-protected-resource/mcp', 'oauth-authorization-server']);

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const path = (await params).path.join('/');
  return DOCUMENTS.has(path) ? passOnForAgents(request, `/.well-known/${path}`) : NextResponse.json({ error: 'Not Found', message: 'There is nothing at this address.' }, { status: 404 });
}
