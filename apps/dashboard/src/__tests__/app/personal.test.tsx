/**
 * The dashboard on one person's own computer: the address their terminal
 * opened lets them in with nothing to type, a browser it was not meant for is
 * told the command, and what is for several people is not there. Only fetch
 * (the network) is replaced.
 */

import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import LinkPage from '../../app/link/page';
import LoginPage from '../../app/login/page';
import { OnYourComputer } from '@/components/agents';
import { navFor } from '@/lib/navigation';
import { PersonalProvider } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo, nav } from '../navigation';

const refresh = vi.fn(() => Promise.resolve());
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: null, loading: false, refresh, login: vi.fn(), submitting: false, error: null }) }));

const TOKEN = 'b'.repeat(64);
const sent: Array<{ url: string; body: unknown }> = [];
let linkIsUsed = false;
const mine = (page: ReactElement) => render(<PersonalProvider personal>{page}</PersonalProvider>);
const openAt = (address: string) => {
  goTo(address.split('#')[0]!);
  window.history.replaceState(null, '', address);
  mine(<LinkPage />);
};

beforeEach(() => {
  sent.length = 0;
  linkIsUsed = false;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    sent.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (String(url).endsWith('/links/open')) {
      return Promise.resolve(linkIsUsed
        ? jsonResponse({ error: 'Not Found', message: 'It was used already. Ask an admin for a new link.', code: 'LINK_UNKNOWN' }, 404)
        : jsonResponse({ data: { kind: 'sign-in', email: '', role: 'admin', username: 'ada', expiresAt: '2027-01-01T00:05:00.000Z' } }));
    }
    return Promise.resolve(jsonResponse({ data: { user: { id: 'u1', username: 'ada', role: 'admin' } } }));
  });
});

describe('the address a terminal opened', () => {
  it('lets its person in at their project, and asks nothing of them', async () => {
    openAt(`/link?to=%2Fprojects%2Fshop#${TOKEN}`);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/projects/shop'));
    expect(sent.filter((r) => r.url === '/api/auth/link')).toEqual([{ url: '/api/auth/link', body: { token: TOKEN } }]);
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it('goes to no other site, whoever wrote it', async () => {
    openAt(`/link?to=https%3A%2F%2Felsewhere.example#${TOKEN}`);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/'));
  });

  it('that was used says the command that opens another, and sends nobody to an admin', async () => {
    linkIsUsed = true;
    openAt(`/link?to=%2F#${TOKEN}`);
    expect(await screen.findByText(`${PRODUCT.command} open`)).toBeInTheDocument();
    expect(screen.queryByText(/admin/)).toBeNull();
  });
});

describe('what is for several people', () => {
  it('is not asked for: a browser that is not in yet is told the command, and shown no form', () => {
    goTo('/login');
    mine(<LoginPage />);
    expect(screen.getByText(`${PRODUCT.command} open`)).toBeInTheDocument();
    expect(screen.queryByLabelText('Username or email')).toBeNull();
  });

  it('is not among the pages; everything a person decides with is', () => {
    const labels = (personal: boolean) => navFor('admin', { personal }).flatMap((s) => s.items.map((i) => i.label));
    expect(labels(false).filter((label) => !labels(true).includes(label))).toEqual(['People', 'Single sign-on', 'Audit trail']);
  });

  it('leaves an agent one way in: the command on this computer', () => {
    mine(<OnYourComputer />);
    expect(screen.getByText(`claude mcp add ${PRODUCT.id} -- ${PRODUCT.command} mcp`)).toBeInTheDocument();
    expect(screen.queryByText(/install\.sh/)).toBeNull();
  });
});
