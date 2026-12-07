/**
 * Route segments arrive percent-encoded from Next.js; the API client encodes
 * path segments itself, so the page must hand it the decoded value.
 */

import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { decodeSegment, useRouteParam } from '../../hooks/useRouteParam';
import { getPolicy } from '../../lib/api';
import { jsonResponse } from '../fixtures';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'builtin%3Asecurity-baseline' }),
}));

describe('useRouteParam', () => {
  it('decodes the segment so the client encodes it exactly once', async () => {
    const { result } = renderHook(() => useRouteParam('id'));
    expect(result.current).toBe('builtin:security-baseline');

    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { id: 'builtin:security-baseline' } }));
    await getPolicy(result.current);
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/v1/policies/builtin%3Asecurity-baseline');
  });

  it('keeps a malformed escape as given', () => {
    expect(decodeSegment('100%zz')).toBe('100%zz');
  });
});
