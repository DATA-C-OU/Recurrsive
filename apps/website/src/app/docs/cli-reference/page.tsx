import { Code, DocPage, Section, Table } from '@/components/DocPage';
import { COMMANDS, type Command } from '@/lib/references';
import { pageAt, pageMetadata } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/docs/cli-reference');

export default function CliReferencePage() {
  const { commands: all, globalOptions } = COMMANDS;
  // As its own help has them: by what somebody is doing (the CLI's own words, in the generated reference)
  const groups = [...new Set(all.map((c) => c.group))].map((title) => ({ title, commands: all.filter((c) => c.group === title) }));
  const render = (c: Command) => (
    <Section key={c.name} level={3} id={c.name.split('|')[0]} title={c.name.replace('|', ' · ')}>
      <p>{c.description}</p>
      <Code>{`${PRODUCT.command} ${c.usage}`}</Code>
      {c.options.length > 0 && <Table head={['Option', 'Meaning']} rows={c.options.map(([flag, desc]) => [<code key="f">{flag}</code>, desc])} />}
      {c.subcommands.length > 0 && <Table head={['Subcommand', 'Meaning']} rows={c.subcommands.map(([usage, desc]) => [<code key="u">{usage}</code>, desc])} />}
    </Section>
  );
  return (
    <DocPage
      page={pageAt('/docs/cli-reference')}
      intro={
        <p>
          Generated from the CLI&apos;s own <code>--help</code>, so it lists exactly what exists. Local commands work on the results{' '}
          <code>analyze</code> writes to <code>{PRODUCT.folder}/</code>. Server commands talk to your {PRODUCT.name} server: sign in with{' '}
          <code>{PRODUCT.command} login</code> and the address of your dashboard, which opens in your browser, or set <code>{PRODUCT.setting('API_URL')}</code> and{' '}
          <code>{PRODUCT.setting('API_KEY')}</code> in CI.
        </p>
      }
    >
      <Section id="global-options" title="Global options">
        <p>Given before the command: <code>{PRODUCT.id} --project web analyses</code>.</p>
        <Table head={['Option', 'Meaning']} rows={globalOptions.map(([flag, desc]) => [<code key="f">{flag}</code>, desc])} />
      </Section>
      {groups.map(({ title, commands }) => (
        <Section key={title} title={title}>
          <p>{commands.every((c) => c.scope === 'local') ? 'On a directory of your machine, and what the last analysis of it left there.' : `What your ${PRODUCT.name} server holds, read and changed as you.`}</p>
          {commands.map(render)}
        </Section>
      ))}
    </DocPage>
  );
}
