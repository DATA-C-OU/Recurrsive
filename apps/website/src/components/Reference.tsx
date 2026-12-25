/** The entries of a reference: an operation of the API, a tool, and what either takes. */

import { Fragment } from 'react';
import Link from 'next/link';
import { Inline } from '@/components/Result';
import { Table } from '@/components/DocPage';
import { partAddress } from '@/lib/pages';
import { SHAPES, type Answer, type Field, type Operation, type Shape } from '@/lib/references';

const NAMES = new Set(SHAPES.map((s) => s.name));

/** Words that name shapes, each name a link to where it is described. */
function Linked({ text }: { text: string }) {
  return text.split(/\b([A-Z][A-Za-z]+)\b/).map((part, i) => (NAMES.has(part) ? <Link key={i} href={`/docs/api-shapes#${partAddress(part)}`}>{part}</Link> : part));
}

/** Fields as a table: the name of each (which wraps between its parts), what it is, and what it is for where any says so. */
function FieldTable({ head, fields, mark }: { head: [string, string, string]; fields: readonly Field[]; mark: (field: Field) => string }) {
  if (fields.length === 0) return null;
  const said = fields.some((f) => f.says);
  return (
    <Table
      label={`${head[0]}: ${fields.map((f) => f.name).join(', ')}`}
      head={said ? head : head.slice(0, 2)}
      rows={fields.map((f) => [
        <>
          <code key="n">{f.name.split(/(?<=\.)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</code>
          {mark(f) && <span className="needed"> {mark(f)}</span>}
        </>,
        <Linked key="t" text={f.takes} />,
        ...(said ? [f.says ? <Inline key="s" text={f.says} /> : ''] : []),
      ])}
    />
  );
}

/** What something takes: each field with its values and what it is for. */
export function Fields({ title, fields }: { title: string; fields: readonly Field[] }) {
  return <FieldTable head={[title, 'Takes', 'What it is for']} fields={fields} mark={(f) => (f.required ? 'required' : '')} />;
}

/** What an answer or a shape holds: each field with what it is. */
function Holds({ title, fields }: { title: string; fields: readonly Field[] }) {
  return <FieldTable head={[title, 'Is', 'What it is']} fields={fields} mark={(f) => (f.required ? '' : 'not always there')} />;
}

/** One answer that is not a refusal: its status, and what it holds. */
function Done({ answer: { status, media, holds, fields } }: { answer: Answer }) {
  const kind = media.length === 0 ? 'nothing in it' : media.join() === 'application/json' ? '' : media.join(', ');
  return (
    <>
      <p>
        Answers <strong>{status}</strong>
        {holds && holds !== 'file' && <>: <Linked text={holds} /></>}
        {kind && `, ${kind}`}
      </p>
      <Holds title="In the answer" fields={fields} />
    </>
  );
}

/** What an operation refuses with: each status, and the reasons a program can tell apart. */
function Refusals({ answers }: { answers: readonly Answer[] }) {
  if (answers.length === 0) return null;
  return (
    <p>
      Refuses with{' '}
      {answers.map((a, i) => (
        <span key={a.status}>
          {i > 0 && ', '}<strong>{a.status}</strong>{a.codes.map((c) => <span key={c}> <code>{c}</code></span>)}
        </span>
      ))}
    </p>
  );
}

/** The address of an operation in the reference: `post-api-v1-analyze`. */
const addressOf = ({ method, path }: Operation): string => partAddress(`${method} ${path}`);

/** An operation: its method and address, what it does, the role it needs, what it takes and what it answers. */
export function OperationEntry({ operation: o }: { operation: Operation }) {
  return (
    <article id={addressOf(o)} className="entry">
      <h3><code><span className="method">{o.method}</span> {o.path}</code></h3>
      <p><Inline text={o.says} /> <span className="needed">{o.role === 'public' ? 'Needs no account.' : `Needs the ${o.role} role.`}</span></p>
      <Fields title="In the address" fields={o.query} />
      <Fields title="In the body" fields={o.body} />
      {o.answers.filter((a) => a.status < 400).map((a) => <Done key={a.status} answer={a} />)}
      <Refusals answers={o.answers.filter((a) => a.status >= 400)} />
    </article>
  );
}

/** A shape that answers are made of: what it is, and its fields. */
export function ShapeEntry({ shape: s }: { shape: Shape }) {
  return (
    <article id={partAddress(s.name)} className="entry">
      <h3><code>{s.name}</code></h3>
      {s.says && <p><Inline text={s.says} /></p>}
      {s.of.length > 0 && <p>Every field of <Linked text={s.of.join(' and ')} />{s.fields.length > 0 && ', and:'}</p>}
      <Holds title="Field" fields={s.fields} />
    </article>
  );
}
