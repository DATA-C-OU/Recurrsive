import Link from 'next/link';
import { DocPage, Section, Table } from '@/components/DocPage';
import { Art } from '@/components/Picture';
import { KEPT, RECEIVERS, SENT } from '@/lib/data-handling';
import { pageAt, pageMetadata } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/docs/your-data');

export default function DataPage() {
  return (
    <DocPage
      page={pageAt('/docs/your-data')}
      intro={
        <p>
          What it sends, and what it keeps. {PRODUCT.name} runs on your own machine or server. An analysis reads the code there and runs nothing in it. This page lists every
          request that can leave that machine and everything the server stores. A test reads the source for both, and fails when either has
          no line here.
        </p>
      }
    >
      <div className="boundary">
        <div className="boundary-in">
          <Art name="yours" isFirst />
          <p><strong>On your machine</strong></p>
          <p>The code, the analysis, its results and every decision.</p>
        </div>
        <div className="boundary-out">
          <p><strong>Beyond it, only what you turn on</strong></p>
          <ul>{RECEIVERS.map((name) => <li key={name}>{name}</li>)}</ul>
        </div>
      </div>

      <Section id="sent" title="What it sends">
        <p>
          None of these happens by itself: each is turned on by somebody. There is no telemetry, no usage tracking and no check for updates.
        </p>
        <Table label={`What ${PRODUCT.name} sends`} head={['To', 'What', 'When']} rows={SENT.map((s) => [<strong key="to">{s.to}</strong>, s.what, s.when])} />
        <p>
          With single sign-on, a person&apos;s own browser goes to the identity provider and back; the server makes no request to it. The
          server connects to public addresses only, unless its operator allows an internal one (<code>OUTBOUND_ALLOWED_HOSTS</code>).
        </p>
      </Section>

      <Section id="kept" title="What the server keeps">
        <p>
          The repository is not kept: one given by its address is cloned for the analysis and removed after it. What stays of its code is a
          few lines around each place a result points at and each step that leads there, so that whoever reads the result sees what it is about; what is recognized in
          them as a credential is redacted. An admin turns that off for the server under Settings, which deletes the lines kept until
          then, and a repository says no for itself with <code>output.code: false</code> in its configuration. The command line
          keeps its results in <code>{PRODUCT.folder}/</code> inside the project, those lines among them, and what it read of each file in your user cache directory so
          that the next analysis is faster. The MCP tools keep that same cache and nothing else.
        </p>
        <p>
          <code>{PRODUCT.command} open</code> starts the server and the dashboard on your own computer, where they answer no other. They read
          and write a project&apos;s results in that same folder, and keep the rest (the list of your projects, settings, conversations)
          in <code>~/{PRODUCT.folder}/open</code>, which only your account can read.
        </p>
        <Table label="What the server keeps" head={['What', 'What is in it', 'Until']} rows={KEPT.map((k) => [<strong key="what">{k.what}</strong>, k.holds, k.until])} />
        <p>
          Deleting a project removes its results, history, graph, schedules and reports. Backups are separate copies: the newest 7 are kept
          (<code>BACKUP_KEEP</code>), so something deleted today is in them until they are replaced. The dashboard sets only the cookies
          that sign a person in, and this website sets none.
        </p>
        <p>
          Nothing tells us that something went wrong but you. Where the product offers to <em>tell us</em>, it opens a form on our public tracker
          with the rule or the kind of page, and the version, filled in. Nothing of your project is in it, and nothing is sent before you press there.
        </p>
      </Section>

      <Section title="What this page is not">
        <p>
          It says what the software does. It is not a privacy policy or a processing agreement: whoever runs a server decides who may use it
          and on what terms. How secrets, sessions and roles are protected is in the{' '}
          <a href={`${PRODUCT.source}/blob/main/SECURITY.md`} style={{ textDecoration: 'underline' }}>security policy</a>;
          the settings named here are in <Link href="/docs/deployment" style={{ textDecoration: 'underline' }}>Deployment</Link>.
        </p>
      </Section>
    </DocPage>
  );
}
