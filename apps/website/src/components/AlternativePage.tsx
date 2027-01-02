/**
 * The product beside one other tool: when to choose which, ten questions
 * answered for both, and where each answer about the other was read. Drawn
 * from src/data/alternatives.json, so every tool is asked the same.
 */

import { Fragment } from 'react';
import Link from 'next/link';
import { AboutPage } from '@/components/AboutPage';
import { Band } from '@/components/Band';
import { Table } from '@/components/DocPage';
import { amongst, pageAt, type AlternativePage as Page } from '@/lib/pages';
import { CHOOSE_THIS, QUESTIONS, READ_ON, type Answer } from '@/lib/alternatives';
import { dated } from '@/lib/results';
import { PRODUCT } from '@/lib/product';

/** Where a page of a maker is, as a reader would call it: its host without `www.`. */
const hostOf = (url: string): string => new URL(url).host.replace(/^www\./, '');

/** The pages an answer rests on, each once: the first by the site it is on, and those after it on the same site by a number. */
function Sources({ of }: { of: Answer['from'] }) {
  const hosts = of.map((s) => hostOf(s.url));
  const urls = [...new Set(of.map((s) => s.url))].toSorted((a, b) => hosts.indexOf(hostOf(a)) - hosts.indexOf(hostOf(b)));
  return urls.map((url, i) => {
    const nth = urls.slice(0, i + 1).filter((u) => hostOf(u) === hostOf(url)).length;
    return <Fragment key={url}>{i > 0 && ', '}<a href={url} target="_blank" rel="noopener noreferrer">{nth === 1 ? hostOf(url) : `page ${nth}`}</a></Fragment>;
  });
}

/** What was read of the other tools, when, and how to put it right. */
export function HowItWasRead() {
  return (
    <p className="prose" style={{ maxWidth: 720 }}>
      Read on {dated(READ_ON)}, on each maker’s own public pages, by the makers of {PRODUCT.name}: we have a side in this. Every answer links to
      the page it was read on. &ldquo;Not stated&rdquo; means that we did not find it there, not that the tool cannot do it. Nothing here was measured by
      running the other tools. <a href={PRODUCT.tell('problem', { where: 'Website, the alternatives' })} target="_blank" rel="noopener noreferrer">Tell us what is wrong or out of date</a>, and
      we will correct it. The names belong to their owners.
    </p>
  );
}

export function AlternativePage({ page }: { page: Page }) {
  const { tool } = page;
  return (
    <>
      <AboutPage page={page} />
      <section className="container">
        <header className="band-head page-head">
          <nav aria-label="Where this page is listed"><Link href={page.of}>{pageAt(page.of).title}</Link></nav>
          <h1>{page.title}</h1>
          <p style={{ fontSize: '1.125rem' }}>{tool.name} is {tool.is}. {PRODUCT.name} is an open source tool that says what to fix first in a repository, and checks that the fix landed.</p>
        </header>
        <div className="columns choices">
          <div>
            <h2>Choose {tool.name} when</h2>
            <p>{tool.choose}</p>
            <ul>
              {tool.better.map((b) => <li key={b.says}>{b.says} <Sources of={[b]} /></li>)}
            </ul>
          </div>
          <div>
            <h2>Choose {PRODUCT.name} when</h2>
            <p>{CHOOSE_THIS}</p>
            <ul>{tool.ours.map((o) => <li key={o}>{o}</li>)}</ul>
          </div>
        </div>
      </section>

      <Band title="Side by side" says="The same ten questions of both." isQuiet>
        <div className="compared"><Table
          label={page.title}
          head={['Question', tool.name, PRODUCT.name]}
          rows={QUESTIONS.map((q) => {
            const theirs = tool.answers[q.id];
            return [
              <strong key="q">{q.asks}</strong>,
              <div key="t" className="answer"><p>{theirs.says}</p>{theirs.from.length > 0 && <p className="answer-from">Source: <Sources of={theirs.from} /></p>}</div>,
              <div key="o" className="answer"><p>{q.says}</p><p className="answer-from"><Link href={q.see.path}>{q.see.title}</Link></p></div>,
            ];
          })}
        /></div>
      </Band>

      <Band title="Using both">
        <p className="prose" style={{ maxWidth: 720 }}>{tool.together}</p>
      </Band>

      <Band title="How this was read" isQuiet>
        <HowItWasRead />
        <nav aria-label="Beside other tools" className="beside">
          {amongst(page).filter((p) => p.path !== page.path).map((p) => <Link key={p.path} href={p.path}>{p.title}</Link>)}
        </nav>
      </Band>
    </>
  );
}
