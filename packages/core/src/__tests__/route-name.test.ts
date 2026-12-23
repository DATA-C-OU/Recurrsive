import { describe, expect, it } from 'vitest';
import { routeName } from '../frameworks.js';

describe('a route has one name on every surface', () => {
  it('of its method and path, or in words where one of them says nothing', () => {
    expect(routeName({ method: 'GET', path: '/users/{id}' })).toBe('GET /users/{id}');
    expect(routeName({ method: 'ALL', path: '/users' })).toBe('/users (any method)');
    expect(routeName({ method: 'GET', path: '/cats', version: '2' })).toBe('GET /cats (version 2)');
    expect(routeName({ method: 'POST', path: '' })).toBe("POST (its router's path)");
  });
});
