import Link from 'next/link';
import { AboutPage } from '@/components/AboutPage';
import { Change, Facts, Inline, PlaceShown, Printed } from '@/components/Result';
import { Band } from '@/components/Band';
import { Code } from '@/components/DocPage';
import { dated, EXAMPLE, MADE, RULES, type ShownOpportunity } from '@/lib/results';
import { pageAt, pageMetadata, ruleAddress } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

const { project, opportunities, fixed } = EXAMPLE;

export const metadata = pageMetadata('/example', {
  title: `A real result: ${project.name}`,
  description: `Everything ${PRODUCT.name} found in ${project.name}, a public project: ${opportunities.length} opportunities with the code of each place, how to fix it and why it ranks where it does, and a fix followed to its check.`,
});

/** Places shown with their code before the others are one press away. */
const OPEN_AT_FIRST = 1;

function Opportunity({ o }: { o: ShownOpportunity }) {
  const places = o.cases.flatMap((c) => c.places);
  const more = o.found - o.cases.length;
  const checkYourself = RULES.find((r) => r.id === o.rule)?.checkYourself;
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
        {checkYourself && <p><strong>Check yourself:</strong> <Inline text={checkYourself} /></p>}
      </div>
      <p className="small">
        Why it stands here: <span className="formula">{o.formula}</span>. Found by <Link href={ruleAddress(o.rule)}>{o.rule}</Link>, which says how sure it is and why.
      </p>
    </article>
  );
}

export default function ExamplePage() {
  return (
    <div className="column">
      <AboutPage page={pageAt('/example')} />
      <div className="container">
        <header className="band-head page-head">
          <h1>What {PRODUCT.name} says of {project.name}</h1>
          <p>
            <a href={project.repository} target="_blank" rel="noopener noreferrer">{project.name}</a> is {project.what}, so its flaws are there on purpose and nobody is told on.
            This is all of one analysis, on {dated(MADE.on)}, at commit <code className="inline-code">{project.commit.slice(0, 10)}</code>: {EXAMPLE.findings} findings, {opportunities.length} things to do, the most risk removed for an hour of work first. No language model took part.
          </p>
          <p><strong>{EXAMPLE.gate.verdict === 'fail' ? 'The gate fails' : 'The gate passes'}</strong>: {EXAMPLE.gate.says}</p>
          <p className="small">The same analysis as <a href="/example/report.html">the report the product writes</a>, to share or to print.</p>
        </header>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--rc-space-6)' }}>
          {opportunities.map((o) => <Opportunity key={o.id} o={o} />)}
        </div>
      </div>

      <Band
        title="The first one, fixed and checked"
        says="What the form sent was evaluated as code. It is a number, so it is read as one."
      >
        <div className="opportunity">
          <Change file={fixed.file} lines={fixed.diff} />
          <Printed command={`${PRODUCT.command} change`}>{fixed.says}</Printed>
        </div>
      </Band>

      <Band
        title="See it yourself"
        isQuiet
        says={<>The same commit gives the same list on any machine. Once <Link href="/docs/getting-started" style={{ textDecoration: 'underline' }}>the command line is installed</Link>:</>}
      >
        <Code label="Run the same analysis">{`git clone ${project.repository} && cd ${project.repository.split('/').at(-1)}
git checkout ${project.commit}
${PRODUCT.command} analyze .
${PRODUCT.command} next`}</Code>
      </Band>
    </div>
  );
}
