import { Fragment, type ReactNode } from 'react';
import { inlinePieces } from '../../../../packages/core/src/words';

/**
 * A text in which a path may wrap after a slash: the same characters, with a
 * place to break after each slash that something follows. A long path in a
 * sentence then goes on to the next row between two of its parts, where it
 * broke in the middle of a name ("agents/_c", "omponents/…"). The one way a
 * page lets a path wrap: sentences here, a place's name in `PlaceText`.
 */
export function afterSlashes(text: string): ReactNode {
  const parts = text.split(/(?<=\/)(?=[^\s/])/);
  return parts.length === 1 ? text : parts.map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}

/**
 * Text as the rule engine and the model write it: what stands between
 * backticks is code, between as many as open it, so code that holds a
 * backtick is whole. It is shown as code, without the backticks. Everything
 * else is shown as written: no other markup is read. A path in it, code or
 * not, may wrap after a slash.
 */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {inlinePieces(text).map((piece, i) =>
        piece.code
          ? <code key={i} className="rounded bg-fill px-1 py-0.5 font-mono text-[0.9em] break-words">{afterSlashes(piece.text)}</code>
          : <Fragment key={i}>{afterSlashes(piece.text)}</Fragment>)}
    </>
  );
}
