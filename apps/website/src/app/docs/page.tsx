import Link from 'next/link';
import { AboutPage } from '@/components/AboutPage';
import { Entries } from '@/components/Entries';
import { Art } from '@/components/Picture';
import { DOC_GROUPS, DOCS, pageAt, pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/docs');

export default function DocsPage() {
  return (
    <div className="container doc-index">
      <AboutPage page={pageAt('/docs')} />
      <div className="band-top">
        <header className="band-head">
          <h1>Documentation</h1>
          <p>Everything here describes the product as it is today. What is planned is in the roadmap on GitHub.</p>
        </header>
        <Art name="turn" isFirst />
      </div>
      {DOC_GROUPS.map((group) => (
        <section key={group} className="doc-group">
          <h2>{group}</h2>
          <Entries title="h3" of={DOCS.filter((p) => p.group === group).map((p) => ({ title: p.title, says: p.says, href: p.path }))} />
        </section>
      ))}
      <section className="doc-group">
        <h2>For your assistant</h2>
        <p className="text-secondary">
          Every page is Markdown at its own address with <code>.md</code> after it. <a href="/llms.txt">llms.txt</a> lists them
          and <a href="/llms-full.txt">llms-full.txt</a> is all of them in one file. To give an assistant your own analysis, <Link href="/docs/mcp">connect it over MCP</Link>.
        </p>
      </section>
    </div>
  );
}
