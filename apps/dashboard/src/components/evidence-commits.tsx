/**
 * The commits a finding made from the git history counted, under the
 * evidence that lists them: the day, the id (to find it with `git show`),
 * whether the rule read it as a fix, and its subject. What the rule read is
 * what a person checks it against; the same lines are given to the model.
 */

import type { Evidence } from '@/lib/api';
import { evidenceCommits } from '@/lib/api';

export function EvidenceCommits({ evidence }: { evidence: Pick<Evidence, 'type' | 'data'> }) {
  const history = evidenceCommits(evidence);
  if (!history || history.commits.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1 border-l border-white/10 pl-3" aria-label="Commits counted">
      {history.commits.map((c) => (
        <li key={c.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-text-secondary">
          <time dateTime={c.at} className="tabular-nums">{c.at.slice(0, 10)}</time>
          <code className="text-text-secondary">{c.id}</code>
          {c.fix && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 text-amber-100">fix</span>}
          <span className="min-w-0 break-words text-text-primary">{c.subject}</span>
        </li>
      ))}
    </ul>
  );
}
