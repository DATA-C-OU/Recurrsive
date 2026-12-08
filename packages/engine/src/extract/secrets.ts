/**
 * High-precision credential patterns (`SECRET_PATTERNS`, one list in
 * @recurrsive/core: the same patterns redact what is sent to a model
 * provider), applied to raw file content so they work for every language and
 * config format. Values are never stored: facts keep a redacted preview only.
 */

import type { SecretFact } from '@recurrsive/core';
import { SECRET_PATTERNS, secretPreview } from '@recurrsive/core';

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
  for (const [kind, re] of SECRET_PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(content); m; m = re.exec(content)) {
      const value = m[0];
      const { line, column } = position(m.index);
      out.push({ kind, preview: secretPreview(value), loc: { file: path, line, column } });
    }
  }
  return out;
}
