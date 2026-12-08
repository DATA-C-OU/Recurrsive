/** GET /api/auth/sso/:provider/start — send the browser to the identity provider to sign in. */
import type { NextRequest } from 'next/server';
import { startSso } from '@/lib/server/auth-handlers';

export async function GET(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  return startSso(request, (await context.params).provider);
}
