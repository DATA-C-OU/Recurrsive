/**
 * The audit trail says what each request did as a sentence, from its method
 * and route; a project by its name; a request it does not know by its method
 * and path; and how a request ended when it did not succeed.
 */

import { describe, it, expect } from 'vitest';
import { auditLine, auditOutcome, auditSentence } from '@/lib/audit';

describe('audit sentences', () => {
  it('says what a known request did', () => {
    expect(auditSentence({ method: 'PATCH', url: '/api/v1/opportunities/abc' })).toBe('recorded a decision on an opportunity');
    expect(auditSentence({ method: 'POST', url: '/api/v1/auth/login' })).toBe('signed in');
    expect(auditSentence({ method: 'PUT', url: '/api/v1/rules/security.sql-injection' })).toBe('switched the rule security.sql-injection');
    expect(auditSentence({ method: 'POST', url: '/api/v1/users/u2/password-link' })).toBe('made a link to a new password');
    expect(auditSentence({ method: 'POST', url: '/api/v1/links/use' })).toBe('came in by a link');
    expect(auditSentence({ method: 'POST', url: '/api/v1/analyze?project=shop' })).toBe('ran an analysis');
  });

  it('names what was changed where the address does not, and nothing that was not', () => {
    const saved = { method: 'PUT', url: '/api/v1/connections/accounts' };
    expect(auditSentence({ ...saved, resourceId: 'dev.azure.com/acme' })).toBe('saved the token for dev.azure.com/acme');
    expect(auditSentence({ ...saved, resourceId: 'accounts' })).toBe('saved the token for a system the team works in');
  });

  it('names a project by its name when it knows it', () => {
    const names = { project: (id: string) => (id === 'p1' ? 'Shop (production)' : id) };
    expect(auditSentence({ method: 'DELETE', url: '/api/v1/projects/p1' }, names)).toBe('deleted the project Shop (production)');
    expect(auditSentence({ method: 'DELETE', url: '/api/v1/projects/p9' }, names)).toBe('deleted the project p9');
  });

  it('says an unknown request by its method and path, without guessing', () => {
    expect(auditSentence({ method: 'GET', url: '/api/v1/opportunities?status=open' })).toBe('opened /api/v1/opportunities');
    expect(auditSentence({ method: 'POST', url: '/api/v1/something/new' })).toBe('sent /api/v1/something/new');
  });

  it('says how a request ended when it did not succeed', () => {
    expect(auditOutcome(200)).toBeNull();
    expect(auditOutcome(403)).toBe('refused (403)');
    expect(auditOutcome(409)).toBe('not done (409)');
    expect(auditOutcome(502)).toBe('failed (502)');
  });

  it('names who did it: the account, or what sends the request when nobody was signed in', () => {
    expect(auditLine({ method: 'POST', url: '/api/v1/auth/login', username: 'ada', statusCode: 200 })).toEqual({ who: 'ada', what: 'signed in', outcome: null });
    expect(auditLine({ method: 'POST', url: '/api/v1/auth/login', statusCode: 401 })).toEqual({ who: 'Someone', what: 'tried to sign in', outcome: 'refused (401)' });
    expect(auditLine({ method: 'POST', url: '/api/v1/hooks/push', resourceId: 'Azure DevOps', statusCode: 202 })).toEqual({ who: 'Azure DevOps', what: 'told of a push', outcome: null });
    expect(auditLine({ method: 'POST', url: '/api/v1/hooks/push', resourceId: 'hooks', statusCode: 401 })).toEqual({ who: 'Someone', what: 'told of a push', outcome: 'refused (401)' });
    expect(auditLine({ method: 'GET', url: '/api/v1/projects', statusCode: 401 }).who).toBe('Someone not signed in');
  });
});
