/**
 * The way to tell the makers opens a public form, so what it fills in is the
 * product's own: the rule, the kind of page, the build. Nothing that names a
 * project, an opportunity or a person is in the address.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { pageKind, TellUs } from '@/components/tell-us';
import { BuildProvider } from '@/lib/build';
import { PRODUCT } from '@/lib/product';
import { goTo } from '../navigation';

const filledIn = () => Object.fromEntries(new URL(screen.getByRole<HTMLAnchorElement>('link').href).searchParams);

describe('telling the makers', () => {
  it('says the kind of page, and not whose project or which opportunity', () => {
    goTo('/projects/secret-shop/opportunities/24c341ce-63fc-58b5-927c-8705a7de5b9f');
    render(<BuildProvider commit="282e8d72ae42bbb8dd6f920d875acb053df0c0de"><TellUs>tell us</TellUs></BuildProvider>);
    expect(filledIn()).toEqual({ template: 'problem.yml', where: 'Dashboard, /projects/…/opportunities/…', version: '282e8d72ae42' });
    expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('says the rule, and no version where the build recorded none', () => {
    goTo('/projects/secret-shop/overview');
    render(<TellUs rule="security.sql-built-from-input">tell its makers</TellUs>);
    expect(screen.getByRole<HTMLAnchorElement>('link').href).toBe(PRODUCT.tell('wrong-rule', { rule: 'security.sql-built-from-input' }));
  });

  it('leaves out a name however it is written in the address', () => {
    expect(pageKind('/projects/my%20shop/map', { project: 'my shop' })).toBe('/projects/…/map');
    expect(pageKind('/docs/a/b', { path: ['a', 'b'] })).toBe('/docs/…/…');
    expect(pageKind('/settings', {})).toBe('/settings');
  });
});
