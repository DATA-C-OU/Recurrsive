/**
 * What a Python handler does with the body of the request it answers: whether
 * it reads what is in it, and whether it checks what it read. Read from the
 * handler's own code, its strings and comments left out, following the names
 * it gives the body and what it takes from it.
 */

import { FORMATS_READ } from './frameworks.js';

/** The body as a value: FastAPI's, Flask's, Django's and aiohttp's ways to read it as JSON, a form or uploaded files, Tornado's, Falcon's and Flask-RESTX's. */
const VALUE = String.raw`(?:request\.(?:json|form|files|values|get_json|data|POST|FILES)\b|request\.post\(\)|self\.(?:get_body_arguments?|get_json_body)\(|\breq\.(?:media\b|get_media\()|\bapi\.payload\b)`;
/** A function that mentions none of these reads no body: what is asked first, before its code is read. */
export const MENTIONS_REQUEST = /\brequest\b|\breq\.|\bself\.get_(?:body|json)|\bapi\.payload\b/;
/** The body as bytes: read this way it is only carried until something parses it (Starlette and Flask are asked for it, Django holds it). */
const BYTES = String.raw`request\.(?:body\b\(?|get_data\(|read\()`;
/** The body's fields by name: the mappings a test may be made on without taking a value. */
const FIELDS = String.raw`request\.(?:POST|FILES|data|form|files|values|json)\b`;
const FIELD = String.raw`${FIELDS}(?:\.get\([^()]*\)|\[[^\]]*\])`;
/**
 * What only asks about the body and takes nothing from it: whether a field
 * is there (`"confirm" in request.POST`), whether one is set (`if
 * request.POST.get("all"):`), whether one is a value the code names
 * (`request.POST.get("state") == "on"`, `… in ("a", "b")`).
 */
const TESTS = new RegExp([
  String.raw`(?:["'][^"'\n]*["']|\b\w+)\s+(?:not\s+)?in\s+${FIELDS}(?![.\[(])`,
  String.raw`${FIELD}\s*(?:[=!]=|(?:not\s+)?in\s*[(\[{]|is\b)`,
  String.raw`\b(?:if|elif|while|and|or|not)\s+${FIELD}\s*(?=:|\band\b|\bor\b)`,
].join('|'), 'g');
/** What makes values of bytes or text. */
const PARSES = String.raw`(?:loads|parse_qsl?|safe_load|model_validate_json|validate_json|parse_raw)`;

/** A parameter typed with a request model (FastAPI validates what it declares). */
const TYPED_BODY = /:\s*[A-Z][A-Za-z0-9_]*(Model|Request|Body|Schema|In|Create|Update)\b/;
/** A parameter FastAPI fills from the body by its declaration, and refuses the request when it does not fit. */
const DECLARED = /\b(?:Form|File|Body)\(|:\s*(?:[\w[\].,][\w[\]., ]*\b)?UploadFile\b/;

/**
 * An object or a list whose type says nothing of what it holds (`dict`,
 * `Dict[str, Any]`, `list[dict]`, `Mapping[str, object]`). One that says
 * what its values are (`dict[str, float]`, `list[ItemIn]`) is checked by
 * FastAPI value by value, as a model is.
 */
const HOLDS_ANYTHING = String.raw`(?:dict|Dict|list|List|Mapping)\b(?:\[\s*(?:\w+\s*,\s*)?(?:Any|object|(?:dict|Dict|list|List)(?:\[\s*(?:\w+\s*,\s*)?(?:Any|object)\s*\])?)\s*\])?(?!\s*\[)`;
/** A body declared as any object or list at all (`data: dict = Body(...)`): FastAPI hands it over as it came. */
const DECLARED_LOOSE = new RegExp(String.raw`\b(\w+)\s*:\s*(?:Annotated\[\s*)?(?:${HOLDS_ANYTHING}|(?:Any|object)\b)(?:\s*\|\s*None)?\s*[,=]\s*(?:\w+\.)?Body\(`, 'g');
/**
 * A parameter that is any object or list at all, with nothing that says
 * where it is from (`payload: dict`, `items: List[Any] = None`): FastAPI
 * takes it from the body, as it came.
 */
const BARE_LOOSE = new RegExp(String.raw`\b(\w+)\s*:\s*${HOLDS_ANYTHING}(?:\s*\|\s*None)?\s*(?:=\s*(?:None|\{\}|\[\]))?(?=\s*(?:,|\)|$))`, 'g');
/** A parameter that is an object or a list of values of a type (`discounts: dict[str, float]`, `ids: list[int]`): FastAPI takes it from the body and refuses values of another type. */
const TYPED_VALUES = /:\s*(?:Optional\[\s*)?(?:dict|Dict|list|List|Mapping)\[/;
/** A parameter another function fills (`user: UserModel = Depends(current_user)`), or the query, the path, a header or a cookie does: its type says nothing of the body. */
const FILLED_ELSEWHERE = /\b(?:Depends|Security|Query|Path|Header|Cookie)\(/;

/**
 * The parameters of a signature, one by one: its text between the
 * parentheses, cut at the commas that are in no bracket and no string (a
 * default may be a call whose own arguments hold both).
 */
function parametersOf(params: string): string[] {
  const text = params.trim();
  const inner = text.startsWith('(') && text.endsWith(')') ? text.slice(1, -1) : text;
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let at = 0; at < inner.length; at++) {
    const c = inner[at]!;
    if (quote !== '') {
      if (c === '\\') at++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      out.push(inner.slice(start, at));
      start = at + 1;
    }
  }
  out.push(inner.slice(start));
  return out.map((parameter) => parameter.trim()).filter((parameter) => parameter !== '');
}

/** What a function named for refusing something names: a fault (`reject_option_injection`), not what someone rejects (`reject_message`). */
const REFUSES = String.raw`\b(?=\w*?(?<![^\W_])reject_)(?=\w*(?:inject|invalid|unsafe|malform|unknown|escalat|travers|oversiz|disallow))\w+`;
/** What checks a value it is given: a schema's own methods, and a function named for it (`validate_team`, `_parse_update`), or for the question it answers about a value (`url_is_local`, `is_zipfile`), but not whether there is one (`is_empty`) or who asks (`is_authorized`). */
const SCHEMA_CHECK = String.raw`\.(?:model_validate(?:_json|_strings)?|validate(?:_python|_json|_strings)?|parse_obj|parse_raw)`;
const NAMED_CHECK = String.raw`(?:\b_*(?:(?:is_)?valid\w*|(?:parse|check|assert|verify|sanitize|ensure|coerce)(?:_\w+)?)|\b(?=\w*?(?<![^\W_])(?:is_(?!empty|none|null|blank|auth|admin|logged|owner|staff)|validate_))\w+|${REFUSES})`;
/** What refuses text that is not of a kind: a conversion to a number or an identifier, a pattern it has to match. */
const KIND_CHECK = String.raw`\b(?:int|float|Decimal|UUID|fullmatch|match)`;
/** What a form or a serializer made of the body is asked, to know whether the body fits (Django, the REST framework, WTForms). */
const OBJECT_CHECK = String.raw`\.(?:is_valid|full_clean|validate|validate_on_submit)\(`;
/** What reads the request by itself and says whether it is valid, whatever it is given: a form (Flask-WTF, WTForms), a function named for it (`validate_request_body(request)`, `_is_request_valid()`). */
const REQUEST_CHECK = String.raw`\bvalidate_on_submit\(|\b(?=\w*form)\w+\.(?:validate|is_valid)\(|\b_*validate_(?=\w*(?:request|body|payload|input|json|form))\w+\(|\b_*is_(?:request|body|payload|input|form)_valid\(`;
/** A check is also a type test (`isinstance`) or a comparison with the secret that is expected (`compare_digest`). */
/** Marshmallow's schemas check what they load: one named for what it is, or any, or a model made of it (`Order(**data)`; pydantic), in code that catches the refusal. */
const SCHEMA_LOAD = String.raw`\b(?=\w*?[Ss]chema)\w+(?:\([^()]*\))?\.loads?`;
const ANY_LOAD = String.raw`(?<!\b(?:json|simplejson|ujson|orjson|yaml|toml|tomllib|pickle|marshal|msgpack))\.loads?`;
const CATCHES_REFUSAL = /\bexcept\b[^\n:]*\bValidationError\b/;
/** Parsing a format gives a value, not a checked one. */
const FORMAT = String.raw`\b(?!_*parse_(?:${FORMATS_READ})\b)`;

/** How much of a value is read past the line it starts on, when it opens brackets it closes further down. */
const MAX_VALUE_LENGTH = 4000;

/**
 * What each assignment of a function gives its name: the text of the value,
 * to the end of its line or of the brackets it opens (a call written over
 * several lines is one value, and what is inside it is not an assignment).
 */
function assignments(code: string): Array<{ name: string; from: string }> {
  const found: Array<{ name: string; from: string }> = [];
  let pastLast = 0;
  for (const m of code.matchAll(/^[ \t]*(\w+)[ \t]*(?::[^=\n]+)?=(?!=)[ \t]*/gm)) {
    if (m.index < pastLast) continue;
    const start = m.index + m[0].length;
    let depth = 0;
    let end = start;
    for (; end < code.length && end - start < MAX_VALUE_LENGTH; end++) {
      const char = code[end]!;
      if (char === '(' || char === '[' || char === '{') depth++;
      else if (char === ')' || char === ']' || char === '}') depth--;
      else if (char === '\n' && depth <= 0) break;
    }
    found.push({ name: m[1]!, from: code.slice(start, end) });
    pastLast = end;
  }
  // What an object or a list is filled with (`data.update(request.get_json())`, `fields["name"] = body["name"]`)
  for (const m of code.matchAll(/^[ \t]*(\w+)(?:\.(?:update|append|extend|add)\(|\[[^\]\n]*\][ \t]*=(?!=))([^\n]*)/gm)) found.push({ name: m[1]!, from: m[2]! });
  // What an expression names on the way (`if not (email := data.get("email")):`)
  for (const m of code.matchAll(/\b(\w+)[ \t]*:=[ \t]*([^\n]*)/g)) found.push({ name: m[1]!, from: m[2]! });
  // What a loop takes one by one from a value is given the value's name too
  for (const m of code.matchAll(/^[ \t]*(?:async[ \t]+)?for[ \t]+(\w+(?:,[ \t]*\w+)*)[ \t]+in[ \t]+([^\n:]+):/gm)) for (const name of m[1]!.split(/,[ \t]*/)) found.push({ name, from: m[2]! });
  return found;
}

/** How many names a handler's body is followed under: code gives it a few, and each is an alternative of the patterns that look for a check. */
const MAX_NAMES = 200;

/**
 * The names a function gives the body and what it takes from it, in as many
 * steps as it does: each assignment is read once for the names it mentions,
 * and a name learned leads to the assignments that mention it.
 */
function namesOf(code: string, read: string, from: readonly string[] = []): string[] {
  const assigned = assignments(code);
  const reads = new RegExp(read);
  const mentioning = new Map<string, string[]>();
  const names = new Set<string>(from);
  const learned: string[] = [...from];
  for (const a of assigned) {
    if (reads.test(a.from) && !names.has(a.name)) { names.add(a.name); learned.push(a.name); }
    for (const mentioned of new Set(a.from.match(/\b[A-Za-z_]\w*\b/g) ?? [])) {
      const by = mentioning.get(mentioned);
      if (by) by.push(a.name);
      else mentioning.set(mentioned, [a.name]);
    }
  }
  for (let next = learned.pop(); next !== undefined && names.size < MAX_NAMES; next = learned.pop()) {
    for (const name of mentioning.get(next) ?? []) {
      if (!names.has(name)) { names.add(name); learned.push(name); }
    }
  }
  return [...names].slice(0, MAX_NAMES);
}

/**
 * How a handler treats the body: `reads` when it takes values from it (a
 * proxy that passes its bytes on does not, nor does code that only asks
 * whether a field is there or is a given value), `checks` when what it declares or
 * its own code refuses a body that does not fit. A check in a function it
 * calls is seen by that function's name only.
 */
export function bodyUse(written: string, params: string): { reads: boolean; checks: boolean } {
  const code = written.replace(TESTS, ' ');
  const own = parametersOf(params).filter((parameter) => !FILLED_ELSEWHERE.test(parameter)).join(', ');
  const loose = [...own.matchAll(DECLARED_LOOSE), ...own.matchAll(BARE_LOOSE)].map((m) => m[1]!);
  const typed = own.replace(DECLARED_LOOSE, '').replace(BARE_LOOSE, '');
  const declared = TYPED_BODY.test(own) || DECLARED.test(own.replace(DECLARED_LOOSE, '')) || TYPED_VALUES.test(typed);
  const bytes = namesOf(code, BYTES);
  const given = (names: readonly string[], ...reads: string[]): string => String.raw`\([^()]*?(?:${[...reads, ...names.map((n) => String.raw`\b${n}\b`)].join('|')})`;
  const parsed = new RegExp(String.raw`\b${PARSES}${given(bytes, String.raw`\(?(?:await\s+)?${BYTES}`)}`).test(code);
  const reads = declared || loose.length > 0 || new RegExp(VALUE).test(code) || parsed;
  if (declared || !reads) return { reads, checks: declared };
  const names = namesOf(code, `${VALUE}|${BYTES}`, loose);
  const values = given(names, VALUE, BYTES);
  const checks = [
    `${SCHEMA_CHECK}${values}`, ...(CATCHES_REFUSAL.test(code) ? [`${ANY_LOAD}${values}`, String.raw`\b[A-Z]\w*\(\s*\*\*(?:${[VALUE, ...names.map((n) => String.raw`${n}\b`)].join('|')})`] : [`${SCHEMA_LOAD}${values}`]), `${FORMAT}${NAMED_CHECK}${values}`, String.raw`\bisinstance${values}`, String.raw`\bcompare_digest${values}`, `${KIND_CHECK}${values}`, REQUEST_CHECK,
    // A form or a serializer given the body, then asked whether it is valid: in one expression, or by the name it was given
    String.raw`${values}[^()]*\)${OBJECT_CHECK}`,
    ...(names.length > 0 ? [String.raw`\b(?:${names.join('|')})${OBJECT_CHECK}`] : []),
    // A value held against the ones the code allows: a list written in place, or a constant
    ...(names.length > 0 ? [String.raw`\b(?:${names.join('|')})\s+(?:not\s+)?in\s*(?:[(\[{]|[A-Z][A-Z0-9_]+\b)`] : []),
  ].some((check) => new RegExp(check).test(code));
  return { reads, checks };
}
