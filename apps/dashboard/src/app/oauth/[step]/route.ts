/** What an agent sends while it is being let in, and when it is done. The server beside this one answers. */

import { type NextRequest, NextResponse } from 'next/server';
import { passOnForAgents } from '@/lib/server/pass-on';

const STEPS = new Set(['register', 'token', 'revoke']);

export async function POST(request: NextRequest, { params }: { params: Promise<{ step: string }> }): Promise<Response> {
  const { step } = await params;
  return STEPS.has(step) ? passOnForAgents(request, `/oauth/${step}`) : NextResponse.json({ error: 'Not Found', message: 'There is nothing at this address.' }, { status: 404 });
}
