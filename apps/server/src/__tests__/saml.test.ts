/**
 * SAML verification tests using real XML signatures.
 *
 * The keypairs in fixtures/saml are test-only (self-signed, CN=…-test-*).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildLoginUrl, verifySAMLResponse, resolveRole, spEntityId, acsUrl, SSOConfigurationError } from '../sso/saml.js';
import { ATTACKER_KEY, IDP_KEY, b64, buildResponse, loginRequestId, makeConfig, signAssertion } from './helpers/saml-idp.js';
import { PRODUCT } from '#core';

describe('SAML service provider', () => {
  const savedUrl = process.env['PUBLIC_URL'];
  beforeEach(() => { process.env['PUBLIC_URL'] = `https://${PRODUCT.id}.example.test`; });
  afterEach(() => {
    if (savedUrl === undefined) delete process.env['PUBLIC_URL'];
    else process.env['PUBLIC_URL'] = savedUrl;
  });

  it('accepts a response signed by the configured IdP and maps groups to the highest role', async () => {
    const config = makeConfig();
    const inResponseTo = await loginRequestId(config);
    const xml = signAssertion(buildResponse(config, { inResponseTo, groups: ['eng-leads', 'platform-admins'] }), IDP_KEY);
    const assertion = await verifySAMLResponse(config, b64(xml));
    expect(assertion.email).toBe('ada@example.test');
    expect(assertion.firstName).toBe('Ada');
    expect(assertion.groups).toEqual(['eng-leads', 'platform-admins']);
    expect(assertion.role).toBe('admin');
  });

  it('rejects an unsigned response', async () => {
    const config = makeConfig();
    const inResponseTo = await loginRequestId(config);
    await expect(verifySAMLResponse(config, b64(buildResponse(config, { inResponseTo })))).rejects.toThrow();
  });

  it('rejects a response signed by another key', async () => {
    const config = makeConfig();
    const inResponseTo = await loginRequestId(config);
    const xml = signAssertion(buildResponse(config, { inResponseTo, groups: ['platform-admins'] }), ATTACKER_KEY);
    await expect(verifySAMLResponse(config, b64(xml))).rejects.toThrow();
  });

  it('rejects an assertion modified after signing', async () => {
    const config = makeConfig();
    const inResponseTo = await loginRequestId(config);
    const signed = signAssertion(buildResponse(config, { inResponseTo }), IDP_KEY);
    const tampered = signed.replace(
      '<saml:Attribute Name="givenName">',
      '<saml:Attribute Name="groups"><saml:AttributeValue>platform-admins</saml:AttributeValue></saml:Attribute><saml:Attribute Name="givenName">',
    );
    expect(tampered).not.toBe(signed);
    await expect(verifySAMLResponse(config, b64(tampered))).rejects.toThrow();
  });

  it('rejects a replayed response', async () => {
    const config = makeConfig();
    const inResponseTo = await loginRequestId(config);
    const xml = b64(signAssertion(buildResponse(config, { inResponseTo }), IDP_KEY));
    await verifySAMLResponse(config, xml);
    await expect(verifySAMLResponse(config, xml)).rejects.toThrow();
  });

  it('rejects a response not answering a request we issued', async () => {
    const config = makeConfig();
    await loginRequestId(config);
    const xml = signAssertion(buildResponse(config, { inResponseTo: '_unsolicited' }), IDP_KEY);
    await expect(verifySAMLResponse(config, b64(xml))).rejects.toThrow();
  });

  it('rejects the wrong audience, the wrong issuer and expired assertions', async () => {
    const config = makeConfig();
    const cases: Array<Omit<ResponseOptions, 'inResponseTo'>> = [
      { audience: 'https://other-sp.example.test' },
      { issuer: 'https://evil-idp.example.test' },
      { notOnOrAfter: new Date(Date.now() - 10 * 60 * 1000) },
    ];
    for (const c of cases) {
      const inResponseTo = await loginRequestId(config);
      const xml = signAssertion(buildResponse(config, { inResponseTo, ...c }), IDP_KEY);
      await expect(verifySAMLResponse(config, b64(xml))).rejects.toThrow();
    }
  });

  it('refuses to run without PUBLIC_URL or an IdP certificate', async () => {
    delete process.env['PUBLIC_URL'];
    await expect(buildLoginUrl(makeConfig())).rejects.toBeInstanceOf(SSOConfigurationError);
    process.env['PUBLIC_URL'] = `https://${PRODUCT.id}.example.test`;
    await expect(buildLoginUrl(makeConfig({ certificate: '' }))).rejects.toBeInstanceOf(SSOConfigurationError);
  });

  it('falls back to the default role when no group is mapped', () => {
    expect(resolveRole({ defaultRole: 'viewer', groupRoleMapping: { a: 'admin' } }, ['b'])).toBe('viewer');
    expect(resolveRole({ defaultRole: 'viewer', groupRoleMapping: { a: 'analyst' } }, ['a'])).toBe('analyst');
  });
});
