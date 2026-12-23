/** Whether a text is SQL, whatever language it is written in. */

const SQL_STATEMENT = /\b(insert\s+into|update\s+\S+\s+set|delete\s+from|drop\s+table|alter\s+table)\b/i;
/** What a `select` is followed by in a sentence, not in SQL: "Select the passages from the handbook that answer". */
const PROSE = /^(the|an?|any|one|some|your|our|my|only|those|these|this|that|each|every|which|from)\s/i;
const PROSE_TABLE = /^(the|your|our|my|this|these|those|that|each|every|all|among|within)\s/i;
/**
 * Whether a text holds a SQL statement: one of those above, or a `select`
 * with a `from` after it, both followed by what SQL has there and not by the
 * words of a sentence. The first `select` is the one asked: where it has no
 * `from` after it, none that follows has (as one pattern, each `select` of a
 * text read to the text's end for its own).
 */
export function holdsSql(text: string): boolean {
  if (SQL_STATEMENT.test(text)) return true;
  const select = /\bselect\s+/i.exec(text);
  if (!select) return false;
  const listed = text.slice(select.index + select[0].length);
  const from = /[\s\S]\sfrom\s*/i.exec(listed);
  return from !== null && !PROSE.test(listed) && !PROSE_TABLE.test(listed.slice(from.index + from[0].length));
}
