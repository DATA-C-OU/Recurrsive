/** Whether a text is SQL, whatever language it is written in. */

const SQL_STATEMENT = /\b(insert\s+into|update\s+\S+\s+set|delete\s+from|drop\s+table|alter\s+table)\b/i;
/**
 * Whether a text holds a SQL statement: one of those above, or a `select`
 * with a `from` after it. The first `select` is the one asked: where it has
 * no `from` after it, none that follows has (as one pattern, each `select`
 * of a text read to the text's end for its own).
 */
export function holdsSql(text: string): boolean {
  if (SQL_STATEMENT.test(text)) return true;
  const select = /\bselect\s/i.exec(text);
  return select !== null && /[\s\S]\sfrom\b/i.test(text.slice(select.index + select[0].length));
}
