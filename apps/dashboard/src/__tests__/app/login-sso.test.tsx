/**
 * The login page offers the identity providers the server has, and says why
 * a sign-in through one did not complete. Only fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LoginPage from '../../app/login/page';
import { parseGroupRoles } from '@/lib/sso';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';

const auth = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ login: auth.login, submitting: false, error: null }) }));

function serve(providers: Array<{ id: string; displayName: string }> | 'down') {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    if (u.startsWith('/api/v1/setup/status')) return Promise.resolve(jsonResponse({ data: { setupRequired: false } }));
    if (u.startsWith('/api/v1/sso/public')) {
      return Promise.resolve(providers === 'down' ? jsonResponse({ error: 'Bad Gateway', message: 'unreachable' }, 502) : jsonResponse({ data: providers, total: providers.length }));
    }
    return Promise.resolve(jsonResponse({ data: null }));
  });
}

describe('the login page and single sign-on', () => {
  beforeEach(() => goTo('/login'));

  it('offers each provider as a link that starts the sign-in and keeps where the person was going', async () => {
    serve([{ id: 'okta', displayName: 'Okta' }, { id: 'entra-id', displayName: 'Entra ID' }]);
    goTo('/login?redirect=%2Fprojects%2Fweb%3Ftab%3Dcompare');
    render(<LoginPage />);
    const okta = await screen.findByRole('link', { name: 'Sign in with Okta' });
    expect(okta).toHaveAttribute('href', '/api/auth/sso/okta/start?redirect=%2Fprojects%2Fweb%3Ftab%3Dcompare');
    expect(screen.getByRole('link', { name: 'Sign in with Entra ID' })).toHaveAttribute('href', '/api/auth/sso/entra-id/start?redirect=%2Fprojects%2Fweb%3Ftab%3Dcompare');
    // The password form stays
    expect(screen.getByLabelText('Username or email')).toBeInTheDocument();
  });

  it('signs in with what its fields hold, whoever or whatever filled them', async () => {
    serve([]);
    render(<LoginPage />);
    // As a browser or a tool fills them: the fields hold it, and no event tells the page
    screen.getByLabelText<HTMLInputElement>('Username or email').value = 'ana';
    screen.getByLabelText<HTMLInputElement>('Password').value = 'a password of her own';
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(auth.login).toHaveBeenCalledWith('ana', 'a password of her own'));
  });

  it('shows the password form alone when there is no provider, or the server cannot say', async () => {
    serve([]);
    const none = render(<LoginPage />);
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/sso/public'))).toBe(true));
    expect(screen.queryByTestId('sso-providers')).not.toBeInTheDocument();
    none.unmount();
    serve('down');
    render(<LoginPage />);
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/sso/public'))).toBe(true));
    expect(screen.queryByTestId('sso-providers')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it.each([
    ['rejected', 'The sign-in through Okta could not be verified.'],
    ['no_email', 'Okta sent no email address for you.'],
    ['no_account', 'You have no account here, and accounts are not created automatically for people who sign in through Okta.'],
    ['disabled', 'Your account here is disabled.'],
    ['conflict', 'Your email already has an account here that signs in another way'],
    ['expired', 'That sign-in took too long or was started in another browser.'],
    ['unknown_provider', 'That sign-in provider is no longer configured here.'],
    ['unavailable', 'Single sign-on is not available right now.'],
    ['something-new', 'Single sign-on is not available right now.'],
  ])('says why a sign-in did not complete: %s', async (reason, sentence) => {
    serve([{ id: 'okta', displayName: 'Okta' }]);
    goTo(`/login?sso_error=${reason}&sso_provider=Okta`);
    render(<LoginPage />);
    // The page names the provider only once the server has confirmed it: wait for the providers, then read the alert
    await screen.findByRole('link', { name: 'Sign in with Okta' });
    expect(screen.getByRole('alert')).toHaveTextContent(sentence);
  });
});

describe('what the address can make the login page say', () => {
  it('names a provider only when the server has it', async () => {
    serve([{ id: 'okta', displayName: 'Okta' }]);
    goTo('/login?sso_error=rejected&sso_provider=your%20bank.%20Call%200800%20000%20to%20fix%20it');
    render(<LoginPage />);
    await screen.findByRole('link', { name: 'Sign in with Okta' });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The sign-in could not be verified.');
    expect(alert).not.toHaveTextContent('bank');
  });
});

describe('roles by group', () => {
  it('reads "group = role" lines, whatever the group is called', () => {
    expect(parseGroupRoles('platform-admins = admin\n\n  CN=Eng,OU=Groups = Analyst \n7f3a-9c21=viewer')).toEqual({
      'platform-admins': 'admin', 'CN=Eng,OU=Groups': 'analyst', '7f3a-9c21': 'viewer',
    });
    expect(parseGroupRoles('')).toEqual({});
  });

  it('says which line is not a mapping', () => {
    expect(parseGroupRoles('platform-admins = admin\nengineering = owner')).toMatch(/^Line 2 is not/);
    expect(parseGroupRoles('just-a-group')).toMatch(/^Line 1 is not/);
    expect(parseGroupRoles('= admin')).toMatch(/^Line 1 is not/);
  });
});
