/** POST /api/auth/logout — revoke the server-side session and clear the cookie. */
import type { NextRequest } from 'next/server';
import { logout } from '@/lib/server/auth-handlers';

export function POST(request: NextRequest) {
  return logout(request);
}
