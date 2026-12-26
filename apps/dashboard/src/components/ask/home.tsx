'use client';

/**
 * @module Ask home
 *
 * What the first page opens on where questions are answered: the box, about
 * every project or one of them, and a few questions that have an answer now.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AskBox } from '@/components/ask/box';
import type { Project } from '@/lib/api';
import { askNow, startAnew } from '@/lib/ask';

/** Questions worth asking of these projects as they stand. */
function worthAsking(projects: readonly Project[], about: Project | undefined): string[] {
  const failing = about ? (about.standing?.gate.verdict === 'fail' ? about : undefined) : projects.find((p) => p.standing?.gate.verdict === 'fail');
  return [
    'What should I fix first, and why?',
    ...(failing ? [`Why does ${failing.name} fail its gate?`] : []),
    about || projects.length === 1 ? 'What changed since the last analysis?' : 'Which project needs me most?',
    'What came back after it was fixed?',
  ];
}

export function AskHome({ projects }: { projects: readonly Project[] }) {
  const router = useRouter();
  const [slug, setSlug] = useState('');
  const about = projects.find((p) => p.slug === slug);

  /** A question asked here begins a conversation, on the page of its own. */
  function ask(question: string): Promise<void> {
    startAnew();
    const asked = askNow(question, { project: about?.slug ?? (projects.length === 1 ? projects[0]!.slug : undefined) });
    router.push('/ask');
    return asked;
  }

  return (
    <section aria-label="Ask" className="space-y-3">
      <AskBox
        large
        placeholder={about ? `Ask about ${about.name}` : 'Ask about your projects'}
        onAsk={ask}
        beside={projects.length > 1 ? (
          <label>
            <span className="sr-only">About which project</span>
            <select value={slug} onChange={(e) => setSlug(e.target.value)} className="h-9 max-w-52 truncate rounded-full border border-edge bg-surface pl-3 pr-7 text-sm text-ink max-sm:h-11">
              <option value="">All projects</option>
              {projects.map((p) => <option key={p.id} value={p.slug}>{p.name}</option>)}
            </select>
          </label>
        ) : <span />}
      />
      {/* On a phone one row that is moved sideways: under one another they took the first screen from the projects */}
      <div className="flex flex-wrap items-center gap-2 max-sm:-mx-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 max-sm:[scrollbar-width:none]">
        {worthAsking(projects, about).map((q) => (
          <button key={q} type="button" onClick={() => void ask(q)} className="shrink-0 rounded-full border border-edge bg-surface px-3 py-1.5 text-sm text-ink hover:bg-raised">{q}</button>
        ))}
        <Link href="/ask" className="shrink-0 px-1 text-sm text-link">Your conversations</Link>
      </div>
    </section>
  );
}
