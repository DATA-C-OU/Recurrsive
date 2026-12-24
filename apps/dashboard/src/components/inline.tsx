/**
 * Text as the rule engine and the model write it: what stands between
 * backticks is code, between as many as open it, so code that holds a
 * backtick is whole. It is shown as code, without the backticks. Everything
 * else is shown as written: no other markup is read.
 */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {inlinePieces(text).map((piece, i) =>
        piece.code
          ? <code key={i} className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[0.9em] break-words">{piece.text}</code>
          : piece.text)}
    </>
  );
}

/** A text's pieces, each code or not, as CommonMark reads code spans: a run of backticks opens one, the next run as long closes it. */
export function inlinePieces(text: string): Array<{ text: string; code: boolean }> {
  const runs = [...text.matchAll(/`+/g)].map((m) => ({ at: m.index, end: m.index + m[0].length, closedBy: -1 }));
  const nextOfLength = new Map<number, number>();
  for (let i = runs.length - 1; i >= 0; i--) {
    const length = runs[i]!.end - runs[i]!.at;
    runs[i]!.closedBy = nextOfLength.get(length) ?? -1;
    nextOfLength.set(length, i);
  }
  const pieces: Array<{ text: string; code: boolean }> = [];
  let from = 0;
  for (let i = 0; i < runs.length; i++) {
    const open = runs[i]!;
    const close = runs[open.closedBy];
    if (!close) continue; // nothing closes it: backticks as written
    if (open.at > from) pieces.push({ text: text.slice(from, open.at), code: false });
    const inside = text.slice(open.end, close.at);
    // A space at each end keeps a backtick at the edge of the code apart from those around it
    pieces.push({ text: inside.startsWith(' ') && inside.endsWith(' ') && inside.trim() !== '' ? inside.slice(1, -1) : inside, code: true });
    from = close.end;
    i = open.closedBy;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), code: false });
  return pieces;
}
