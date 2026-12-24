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

/** Before the first word of a query: a comment that names it, a bracket. */
const BEFORE = /^(?:[\s(]|--[^\n]*\n|\/\*[^*]*\*\/)*/;
/** What a statement begins with; after a word everybody uses, what SQL has there (`?` stands for a value written in). */
const COMMAND = new RegExp(`^(?:${[
  'insert|update|delete|truncate|vacuum|analyze|reindex|pragma|explain|grant|revoke|savepoint|attach|detach|optimize|describe|exec|execute|call|declare|upsert|kill|use|set|show|lock|copy|notify|listen',
  '(?:create|alter|drop)\\s+(?:\\?|or\\s+replace|temp|temporary|unlogged|unique|global|virtual|materialized|foreign|external|table|database|schema|view|index|user|role|login|function|procedure|trigger|sequence|type|domain|extension|policy|publication|subscription|tablespace|event|column|constraint|server|keyspace)',
  '(?:merge|replace)\\s+into|refresh\\s+materialized|comment\\s+on|load\\s+data|with\\s+(?:recursive\\s+)?\\S+\\s*(?:\\([^)]*\\)\\s*)?as',
].join('|')})(?![\\w-])`, 'i');

/** A name as SQL writes one: plain, qualified, quoted, or a value written in. */
const NAME = '(?:[\\w.]+|"[^"]*"|`[^`]*`|\\[[^\\]]*\\]|\\?)';
/** What a condition compares with. */
const COMPARES = '(?:=|<|>|!|\\b(?:like|ilike|in|is|between|not)\\b)';
/**
 * How a statement goes on after a text it was handed (`?` stands for it):
 * `${base} where name = '${name}'`. Each clause with what SQL has after it,
 * which a sentence has not: `where` and `and` with a comparison, `join` with
 * what it joins on, `from` with a table and not with the words of a sentence.
 */
const CONTINUES = new RegExp(`^\\?\\s*(?:${[
  `(?:where|and|or|having)\\s+(?:not\\s+)?\\(*\\s*${NAME}\\s*${COMPARES}`,
  `(?:order|group)\\s+by\\s+${NAME}`,
  '(?:limit|offset)\\s+(?:\\?|\\d)',
  `(?:(?:inner|left|right|full|cross)\\s+)?(?:outer\\s+)?join\\s+${NAME}(?:\\s+(?:as\\s+)?\\w+)?\\s+(?:on\\s+\\(*\\s*${NAME}\\s*${COMPARES}|using\\s*\\()`,
  'union(?:\\s+all)?\\s+select\\b', `returning\\s+(?:\\*|${NAME})`, `set\\s+${NAME}\\s*=`, 'values\\s*\\(', 'on\\s+conflict\\b',
].join('|')})`, 'i');

/**
 * Whether a text is SQL where something is known to run it as SQL: what a
 * database is given need not hold a whole statement to be one (`select ` and
 * the columns asked for, `vacuum ` and a table's name), and may go on from
 * one it was handed (`${base} where id = ${id}`). Of a call nobody can be
 * sure of, {@link holdsSql} is asked.
 */
export function runsAsSql(text: string): boolean {
  if (holdsSql(text)) return true;
  const statement = text.slice(BEFORE.exec(text)![0].length);
  const select = /^select(?![\w-])\s*/i.exec(statement);
  if (select) return !PROSE.test(statement.slice(select[0].length));
  if (COMMAND.test(statement)) return true;
  const from = /^\?\s*from\s+/i.exec(statement);
  return from ? !PROSE_TABLE.test(statement.slice(from[0].length)) && /^[\w."`[?]/.test(statement.slice(from[0].length)) : CONTINUES.test(statement);
}
