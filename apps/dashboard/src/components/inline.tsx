/**
 * Text as the rule engine and the model write it: a name in backticks is
 * code. It is shown as code, without the backticks. Everything else is shown
 * as written: no other markup is read.
 */
export function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.length > 2 && part.startsWith('`') && part.endsWith('`')
          ? <code key={i} className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[0.9em] break-words">{part.slice(1, -1)}</code>
          : part)}
    </>
  );
}
