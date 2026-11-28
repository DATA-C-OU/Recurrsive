/** GET /api/auth/ws-token — session token for the WebSocket; same-origin only (see websocketToken). */
import type { NextRequest } from 'next/server';
import { websocketToken } from '@/lib/server/auth-handlers';

export function GET(request: NextRequest) {
  return websocketToken(request);
}
