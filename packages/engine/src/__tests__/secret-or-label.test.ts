/**
 * A literal given to a name is a credential when the name is a secret's and
 * the value reads as a real one. A phrase is not a name ("Your password" as
 * a catalogue's key is a label), and a word is a word in every script: an
 * accented letter is a letter, not a symbol. Found on a product's Turkish
 * catalogue, where the translation of "Your password" was reported as a
 * committed credential at high severity.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';
import { extractPython } from '../extract/python.js';

const lineOf = (source: string, marker: string): number => source.split('\n').findIndex((l) => l.includes(marker)) + 1;

describe('what is said to people is not a credential', () => {
  it('reads catalogues of every language as words, and still finds a password written in the code', () => {
    const source = [
      'export const tr = {',
      "  'Your password': 'Parolanız',",
      "  'Password': 'Şifre-Onayı',",
      "  passwordLabel: 'Contraseña',",
      "  password_hint: 'Kennwörter',",
      "  apiKeyTitle: 'مفتاح-الواجهة',",
      "  secretWord: 'L’accès',",
      '}',
      "const dbPassword = 'Tr0ub4dor&3xK' // written in the code",
      "const config = { apiKey: 'q7Lw9zR2pXv8Kd3M' } // written in the code too",
      "const labels = { 'API key for billing': 'q7Lw9zR2pXv8Kd3M' } // a phrase names nothing, whatever it holds",
    ].join('\n');
    const found = extractTypeScript('src/locales/tr.ts', source).secrets.filter((s) => s.kind === 'password_assignment').map((s) => s.loc.line);
    expect(found).toEqual([lineOf(source, 'dbPassword'), lineOf(source, 'apiKey:')]);
  });

  it('holds in Python too', () => {
    const source = [
      'password_label = "Parolanız"',
      'api_key_title = "Schlüsselwörter"',
      'db_password = "Tr0ub4dor&3xK"',
    ].join('\n');
    const found = extractPython('app/labels.py', source).secrets.filter((s) => s.kind === 'password_assignment').map((s) => s.loc.line);
    expect(found).toEqual([3]);
  });
});
