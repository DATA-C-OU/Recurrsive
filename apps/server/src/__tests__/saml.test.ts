/**
 * SAML verification tests using real XML signatures.
 *
 * The keypairs in fixtures/saml are test-only (self-signed, CN=recurrsive-test-*).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { buildLoginUrl, verifySAMLResponse, resolveRole, spEntityId, acsUrl, SSOConfigurationError } from '../sso/saml.js';
import type { SSOConfig } from '../sso/saml.js';

const fixtures = join(__dirname, 'fixtures', 'saml');
const IDP_KEY = readFileSync(join(fixtures, 'idp.key'), 'utf8');
const IDP_CERT = readFileSync(join(fixtures, 'idp.crt'), 'utf8');
const ATTACKER_KEY = readFileSync(join(fixtures, 'attacker.key'), 'utf8');

const IDP_ENTITY = 'https://idp.example.test/metadata';
let configSeq = 0;

function makeConfig(overrides: Partial<SSOConfig> = {}): SSOConfig {
  configSeq += 1;
  return {
    provider: `okta-${configSeq}`,
    displayName: 'Okta',
    entityId: IDP_ENTITY,
    ssoUrl: 'https://idp.example.test/sso',
    certificate: IDP_CERT,
    attributeMapping: {
      userId: 'uid', email: 'email', firstName: 'givenName', lastName: 'sn', role: 'role', groups: 'groups',
    },
    autoProvision: true,
    defaultRole: 'viewer',
    groupRoleMapping: { 'eng-leads': 'analyst', 'platform-admins': 'admin' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: `2026-01-01T00:00:00.${String(configSeq).padStart(3, '0')}Z`,
    ...overrides,
  };
}

async function loginRequestId(config: SSOConfig): Promise<string> {
  const url = new URL(await buildLoginUrl(config));
  const xml = inflateRawSync(Buffer.from(url.searchParams.get('SAMLRequest')!, 'base64')).toString('utf8');
  return /ID="([^"]+)"/.exec(xml)![1]!;
}

interface ResponseOptions {
  inResponseTo: string;
  email?: string;
  groups?: string[];
  issuer?: string;
  audience?: string;
  notOnOrAfter?: Date;
}

function buildResponse(config: SSOConfig, o: ResponseOptions): string {
  const now = new Date();
  const later = o.notOnOrAfter ?? new Date(now.getTime() + 5 * 60 * 1000);
  const id = `_a${Math.random().toString(16).slice(2)}`;
  const groups = (o.groups ?? []).map((g) => `<saml:AttributeValue>${g}</saml:AttributeValue>`).join('');
  const issuer = o.issuer ?? IDP_ENTITY;
  return `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r${id}" Version="2.0" IssueInstant="${now.toISOString()}" Destination="${acsUrl(config.provider)}" InResponseTo="${o.inResponseTo}">` +
    `<saml:Issuer>${issuer}</saml:Issuer>` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
    `<saml:Assertion ID="${id}" Version="2.0" IssueInstant="${now.toISOString()}">` +
    `<saml:Issuer>${issuer}</saml:Issuer>` +
    `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${o.email ?? 'ada@example.test'}</saml:NameID>` +
    `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="${later.toISOString()}" Recipient="${acsUrl(config.provider)}" InResponseTo="${o.inResponseTo}"/></saml:SubjectConfirmation></saml:Subject>` +
    `<saml:Conditions NotBefore="${new Date(now.getTime() - 1000).toISOString()}" NotOnOrAfter="${later.toISOString()}"><saml:AudienceRestriction><saml:Audience>${o.audience ?? spEntityId(config.provider)}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
    `<saml:AuthnStatement AuthnInstant="${now.toISOString()}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
    `<saml:AttributeStatement>` +
    `<saml:Attribute Name="email"><saml:AttributeValue>${o.email ?? 'ada@example.test'}</saml:AttributeValue></saml:Attribute>` +
    `<saml:Attribute Name="givenName"><saml:AttributeValue>Ada</saml:AttributeValue></saml:Attribute>` +
    (groups ? `<saml:Attribute Name="groups">${groups}</saml:Attribute>` : '') +
    `</saml:AttributeStatement></saml:Assertion></samlp:Response>`;
}

function signAssertion(xml: string, key: string): string {
  const sig = new SignedXml({
    privateKey: key,
    signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  });
  sig.addReference({
    xpath: "//*[local-name(.)='Assertion']",
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'],
    digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
  });
  sig.computeSignature(xml, {
    location: { reference: "//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']", action: 'after' },
  });
  return sig.getSignedXml();
}

const b64 = (xml: string) => Buffer.from(xml, 'utf8').toString('base64');

describe('SAML service provider', () => {
  const savedUrl = process.env['PUBLIC_URL'];
  beforeEach(() => { process.env['PUBLIC_URL'] = 'https://recurrsive.example.test'; });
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
    process.env['PUBLIC_URL'] = 'https://recurrsive.example.test';
    await expect(buildLoginUrl(makeConfig({ certificate: '' }))).rejects.toBeInstanceOf(SSOConfigurationError);
  });

  it('falls back to the default role when no group is mapped', () => {
    expect(resolveRole({ defaultRole: 'viewer', groupRoleMapping: { a: 'admin' } }, ['b'])).toBe('viewer');
    expect(resolveRole({ defaultRole: 'viewer', groupRoleMapping: { a: 'analyst' } }, ['a'])).toBe('analyst');
  });
});
