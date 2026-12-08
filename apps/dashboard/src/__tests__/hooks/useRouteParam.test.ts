/**
 * Route segments arrive percent-encoded from Next.js; the API client encodes
 * path segments itself, so the page must hand it the decoded value.
 */

import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { decodeSegment, useRouteParam } from '../../hooks/useRouteParam';
import { getFinding } from '../../lib/api';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'rule%3Asecurity%2Fsql' }),
}));

describe('useRouteParam', () => {
  it('decodes the segment so the client encodes it exactly once', async () => {
    const { result } = renderHook(() => useRouteParam('id'));
    expect(result.current).toBe('rule:security/sql');

    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { id: 'rule:security/sql' } }));
    await getFinding(result.current);
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/v1/findings/rule%3Asecurity%2Fsql');
  });

  it('keeps a malformed escape as given', () => {
    expect(decodeSegment('100%zz')).toBe('100%zz');
  });
});
