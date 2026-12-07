/**
 * High-precision credential patterns, applied to raw file content so they
 * work for every language and config format. Values are never stored: facts
 * keep a redacted preview only.
 */

import type { SecretFact, SecretKind } from '@recurrsive/core';

const PATTERNS: Array<[SecretKind, RegExp]> = [
  ['aws_access_key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['anthropic_key', /\bsk-ant-(api|admin)\d{2}-[A-Za-z0-9_-]{80,}\b/g],
  ['openai_key', /\bsk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}\b/g],
  ['openai_key', /\bsk-proj-[A-Za-z0-9_-]{80,}\b/g],
  ['github_token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/g],
  ['github_token', /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g],
  ['stripe_secret_key', /\b(sk|rk)_live_[0-9A-Za-z]{24,}\b/g],
  ['slack_token', /\bxox[baprs]-[0-9]{10,}-[0-9A-Za-z-]{10,}\b/g],
  ['google_api_key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['private_key', /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY( BLOCK)?-----/g],
];

export function scanSecrets(path: string, content: string): SecretFact[] {
  const out: SecretFact[] = [];
  const lineStarts = [0];
  for (let i = 0; i < content.length; i++) if (content.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const position = (index: number): { line: number; column: number } => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= index) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: index - lineStarts[lo]! + 1 };
  };
  for (const [kind, re] of PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(content); m; m = re.exec(content)) {
      const value = m[0];
      const { line, column } = position(m.index);
      out.push({ kind, preview: `${value.slice(0, 4)}… (${value.length} chars)`, loc: { file: path, line, column } });
    }
  }
  return out;
}
