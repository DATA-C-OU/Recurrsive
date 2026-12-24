import Link from 'next/link';
import { Change, Facts, Inline, PlaceShown, Printed } from '@/components/Result';
import { Code } from '@/components/DocPage';
import { dated, EXAMPLE, MADE, type ShownOpportunity } from '@/lib/results';
import { pageMetadata } from '@/lib/pages';

const { project, opportunities, fixed } = EXAMPLE;

export const metadata = pageMetadata('/example', {
  title: `A real result: ${project.name}`,
  description: `Everything Recurrsive found in ${project.name}, a public project: ${opportunities.length} opportunities with the code of each place, how to fix it and why it ranks where it does, and a fix followed to its check.`,
});

/** Places shown with their code before the others are one press away. */
const OPEN_AT_FIRST = 1;

function Opportunity({ o }: { o: ShownOpportunity }) {
  const places = o.cases.flatMap((c) => c.places);
  const more = o.found - o.cases.length;
  return (
    <article id={o.rule} className="opportunity framed">
      <div className="stack">
        <h2>{o.rank}. {o.title}</h2>
        <Facts o={o} of={opportunities.length} />
        <p><Inline text={o.why} /></p>
      </div>
      <div className="stack">
        <h3 style={{ fontSize: '0.95rem' }}>What is wrong, and where</h3>
        {o.cases.map((c, i) => (
          <div key={c.statement} className="stack">
            <p><Inline text={c.statement} /></p>
            {c.places.map((p) => (places.indexOf(p) < OPEN_AT_FIRST || (i === 0 && !p.lines)
              ? <PlaceShown key={p.name} place={p} />
              : <details key={p.name} className="more"><summary>{p.name}</summary><PlaceShown place={p} /></details>))}
          </div>
        ))}
        {more > 0 && <p className="small">and {more} more, in the <a href="/example/report.html">whole report</a></p>}
      </div>
      <div>
        <h3 style={{ fontSize: '0.95rem' }}>How to fix it</h3>
        <p><Inline text={o.fix} /></p>
      </div>
      <p className="small">
        Why it stands here: <span className="formula">{o.formula}</span>. Found by <Link href={`/docs/rules#${o.rule}`}>{o.rule}</Link>, which says how sure it is and why.
      </p>
    </article>
  );
}

export default function ExamplePage() {
  return (
    <div className="container" style={{ maxWidth: 940 }}>
      <header className="band-head" style={{ margin: 'var(--rc-space-16) 0 var(--rc-space-8)' }}>
        <h1 style={{ fontSize: 'clamp(2rem, 4vw, 2.75rem)' }}>What Recurrsive says of {project.name}</h1>
        <p>
          <a href={project.repository} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>{project.name}</a> is {project.what}, so its flaws are there on purpose and nobody is told on.
          This is all of one analysis, on {dated(MADE.on)}, at commit <code className="inline-code">{project.commit.slice(0, 10)}</code>: {EXAMPLE.findings} findings, {opportunities.length} things to do, the most risk removed for an hour of work first. No language model took part.
        </p>
        <p><strong>The gate fails</strong>: {EXAMPLE.gate.says}</p>
        <p className="small">The same analysis as <a href="/example/report.html">the report the product writes</a>, to share or to print.</p>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--rc-space-6)' }}>
        {opportunities.map((o) => <Opportunity key={o.id} o={o} />)}
      </div>

      <section className="band">
        <div className="band-head">
          <h2>The first one, fixed and checked</h2>
          <p>What the form sent was evaluated as code. It is a number, so it is read as one.</p>
        </div>
        <div className="opportunity">
          <Change file={fixed.file} lines={fixed.diff} />
          <Printed command="recurrsive change">{fixed.says}</Printed>
        </div>
      </section>

      <section className="band" style={{ paddingTop: 0 }}>
        <div className="band-head" style={{ marginBottom: 'var(--rc-space-4)' }}>
          <h2>See it yourself</h2>
          <p>The same commit gives the same list on any machine. Once <Link href="/docs/getting-started" style={{ textDecoration: 'underline' }}>the command line is built</Link>:</p>
        </div>
        <Code label="Run the same analysis">{`git clone ${project.repository} && cd ${project.repository.split('/').at(-1)}
git checkout ${project.commit}
recurrsive analyze .
recurrsive next`}</Code>
      </section>
    </div>
  );
}
