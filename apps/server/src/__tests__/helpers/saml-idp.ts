/**
 * A test identity provider: builds SAML responses and signs their assertion
 * with a real XML signature, as an identity provider does. The keypairs in
 * fixtures/saml are test-only (self-signed, CN=recurrsive-test-*).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { buildLoginUrl, spEntityId, acsUrl } from '../../sso/saml.js';
import type { SSOConfig } from '../../sso/saml.js';

const fixtures = join(__dirname, '..', 'fixtures', 'saml');
export const IDP_KEY = readFileSync(join(fixtures, 'idp.key'), 'utf8');
export const IDP_CERT = readFileSync(join(fixtures, 'idp.crt'), 'utf8');
export const ATTACKER_KEY = readFileSync(join(fixtures, 'attacker.key'), 'utf8');

export const IDP_ENTITY = 'https://idp.example.test/metadata';
let configSeq = 0;

export function makeConfig(overrides: Partial<SSOConfig> = {}): SSOConfig {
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

export async function loginRequestId(config: SSOConfig): Promise<string> {
  const url = new URL(await buildLoginUrl(config));
  const xml = inflateRawSync(Buffer.from(url.searchParams.get('SAMLRequest')!, 'base64')).toString('utf8');
  return /ID="([^"]+)"/.exec(xml)![1]!;
}

export interface ResponseOptions {
  inResponseTo: string;
  email?: string;
  /** The NameID (default: the email). An opaque one is what a provider sends when it is not set to send the address. */
  nameId?: string;
  /** The name of the attribute carrying the email (default `email`); null sends none. */
  emailAttribute?: string | null;
  /** The name of the attribute carrying the groups (default `groups`). */
  groupsAttribute?: string;
  groups?: string[];
  issuer?: string;
  audience?: string;
  notOnOrAfter?: Date;
}

export function buildResponse(config: SSOConfig, o: ResponseOptions): string {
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
    `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:${o.nameId ? 'unspecified' : 'emailAddress'}">${o.nameId ?? o.email ?? 'ada@example.test'}</saml:NameID>` +
    `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="${later.toISOString()}" Recipient="${acsUrl(config.provider)}" InResponseTo="${o.inResponseTo}"/></saml:SubjectConfirmation></saml:Subject>` +
    `<saml:Conditions NotBefore="${new Date(now.getTime() - 1000).toISOString()}" NotOnOrAfter="${later.toISOString()}"><saml:AudienceRestriction><saml:Audience>${o.audience ?? spEntityId(config.provider)}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
    `<saml:AuthnStatement AuthnInstant="${now.toISOString()}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
    `<saml:AttributeStatement>` +
    (o.emailAttribute === null ? '' : `<saml:Attribute Name="${o.emailAttribute ?? 'email'}"><saml:AttributeValue>${o.email ?? 'ada@example.test'}</saml:AttributeValue></saml:Attribute>`) +
    `<saml:Attribute Name="givenName"><saml:AttributeValue>Ada</saml:AttributeValue></saml:Attribute>` +
    (groups ? `<saml:Attribute Name="${o.groupsAttribute ?? 'groups'}">${groups}</saml:Attribute>` : '') +
    `</saml:AttributeStatement></saml:Assertion></samlp:Response>`;
}

export function signAssertion(xml: string, key: string): string {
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

export const b64 = (xml: string) => Buffer.from(xml, 'utf8').toString('base64');

