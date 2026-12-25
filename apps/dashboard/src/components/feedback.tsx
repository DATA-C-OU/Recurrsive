/** How what was just done went, under what did it: said to a screen reader too. */
export type Result = { ok: boolean; message: string };

export function Feedback({ result }: { result: Result | null }) {
  if (!result) return null;
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-success' : 'text-danger'}`}>
      {result.message}
    </p>
  );
}
