/** Reading what a system answered: an answer from elsewhere is unknown until it is read. */

/** One field of an answer; undefined where it has none. */
export function field(answer: unknown, name: string): unknown {
  return answer !== null && typeof answer === 'object' && Object.hasOwn(answer, name) ? (answer as Readonly<Record<string, unknown>>)[name] : undefined;
}

/** A field further in: `data.issue.url`. */
export const within = (answer: unknown, ...names: string[]): unknown => names.reduce(field, answer);

/** A list in an answer; none where it has none. */
export const listIn = (answer: unknown, ...names: string[]): unknown[] => {
  const list = within(answer, ...names);
  return Array.isArray(list) ? list : [];
};

/** A field as text; null where there is none. */
export function textIn(answer: unknown, ...names: string[]): string | null {
  const value = within(answer, ...names);
  return typeof value === 'string' && value !== '' ? value : typeof value === 'number' ? String(value) : null;
}

/** Where systems say why not, each under a name of its own. */
const SAID = ['message', 'messages', 'error', 'errors', 'errorMessages', 'error_description', 'userPresentableMessage', 'base'];

/** What a refusal says in words, wherever its system puts them. */
export function reasonIn(answer: unknown, depth = 0): string[] {
  if (typeof answer === 'string') return answer.trim() && answer.length < 500 ? [answer.trim()] : [];
  if (answer === null || typeof answer !== 'object' || depth > 4) return [];
  const its = Array.isArray(answer) ? answer.slice(0, 5) : depth > 0 && !SAID.some((name) => Object.hasOwn(answer, name))
    // `{ "summary": "You must specify a summary" }`: what is wrong by the field it is wrong in
    ? Object.values(answer).slice(0, 5)
    : SAID.map((name) => field(answer, name));
  return [...new Set(its.flatMap((one) => reasonIn(one, depth + 1)))];
}
