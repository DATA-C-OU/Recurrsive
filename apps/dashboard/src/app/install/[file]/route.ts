/** The archive an installer fetches from the address it was asked at. */

import type { NextRequest } from 'next/server';
import { passOnAsAsked } from '@/lib/server/pass-on';

export const GET = async (request: NextRequest, { params }: { params: Promise<{ file: string }> }) =>
  passOnAsAsked(request, `/install/${encodeURIComponent((await params).file)}`);
