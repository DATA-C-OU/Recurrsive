/** The entries of a reference: an operation of the API, a tool, and what either takes. */

import { Inline } from '@/components/Result';
import { Table } from '@/components/DocPage';
import { partAddress } from '@/lib/pages';
import type { Field, Operation } from '@/lib/references';

/** What something takes: each field with its values and what it is for. */
export function Fields({ title, fields }: { title: string; fields: readonly Field[] }) {
  if (fields.length === 0) return null;
  return (
    <Table
      label={`${title}: ${fields.map((f) => f.name).join(', ')}`}
      head={[title, 'Takes', 'What it is for']}
      rows={fields.map((f) => [
        <><code key="n">{f.name}</code>{f.required && <span className="needed"> required</span>}</>,
        f.takes,
        f.says ? <Inline key="s" text={f.says} /> : '',
      ])}
    />
  );
}

/** The address of an operation in the reference: `post-api-v1-analyze`. */
const addressOf = ({ method, path }: Operation): string => partAddress(`${method} ${path}`);

/** An operation: its method and address, what it does, the role it needs and what it takes. */
export function OperationEntry({ operation: o }: { operation: Operation }) {
  return (
    <article id={addressOf(o)} className="entry">
      <h3><code><span className="method">{o.method}</span> {o.path}</code></h3>
      <p><Inline text={o.says} /> <span className="needed">{o.role === 'public' ? 'Needs no account.' : `Needs the ${o.role} role.`}</span></p>
      <Fields title="In the address" fields={o.query} />
      <Fields title="In the body" fields={o.body} />
    </article>
  );
}
