/** GET /api/auth/session — the signed-in user, or `{ user: null }`. */
import type { NextRequest } from 'next/server';
import { currentSession } from '@/lib/server/auth-handlers';

export function GET(request: NextRequest) {
  return currentSession(request);
}
