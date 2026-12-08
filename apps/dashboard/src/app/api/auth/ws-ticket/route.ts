/** POST /api/auth/ws-ticket — a one-time ticket for the event stream; same-origin only (see websocketTicket). */
import type { NextRequest } from 'next/server';
import { websocketTicket } from '@/lib/server/auth-handlers';

export function POST(request: NextRequest) {
  return websocketTicket(request);
}
