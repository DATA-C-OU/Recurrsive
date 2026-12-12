/**
 * Single sign-on: an identity provider is set up with this server's addresses
 * before it can give what the form asks for, so the form shows them as soon
 * as the provider id is typed, from the server. Only fetch is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import SsoPage from '../../app/sso/page';
import { ProjectsProvider } from '@/lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const SERVER = 'https://api.example.test';

describe('Single sign-on page', () => {
  it('shows what to enter at the identity provider as soon as the provider id is typed', async () => {
    const asked: string[] = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation((input: string) => {
      const url = String(input);
      const projects = answerProjects(url);
      if (projects) return Promise.resolve(projects);
      const addresses = /^\/api\/v1\/sso\/service-provider\/([^/?]+)$/.exec(url);
      if (addresses) {
        asked.push(addresses[1]!);
        const id = addresses[1]!;
        return Promise.resolve(jsonResponse({ data: { acsUrl: `${SERVER}/api/v1/sso/callback/${id}`, entityId: `${SERVER}/api/v1/sso/metadata/${id}`, metadataUrl: `${SERVER}/api/v1/sso/metadata/${id}` }, problem: null }));
      }
      return Promise.resolve(jsonResponse({ data: [], total: 0, problem: null }));
    });
    goTo('/sso');
    render(<SsoPage />, { wrapper: ProjectsProvider });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add provider' }))[0]!);
    expect(screen.getByText('Type the provider id above: the addresses are made from it.')).toBeInTheDocument();

    // an id the server would refuse is not asked about
    fireEvent.change(screen.getByLabelText('Provider id'), { target: { value: 'Bad Id' } });
    expect(screen.getByText('Type the provider id above: the addresses are made from it.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Provider id'), { target: { value: 'entra-id' } });
    const reply = await screen.findByText(`${SERVER}/api/v1/sso/callback/entra-id`);
    // the entity id is the metadata address: both lines name it
    expect(within(reply.closest('dl')!).getAllByText(`${SERVER}/api/v1/sso/metadata/entra-id`)).toHaveLength(2);
    expect(asked).toEqual(['entra-id']);
  });
});
