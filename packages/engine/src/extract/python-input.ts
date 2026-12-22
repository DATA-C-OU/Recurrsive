/**
 * What a Python handler does with the body of the request it answers: whether
 * it reads what is in it, and whether it checks what it read. Read from the
 * handler's own code, its strings and comments left out, following the names
 * it gives the body and what it takes from it.
 */

/** The body as a value: FastAPI's, Flask's and Django's ways to read it as JSON, a form or uploaded files. */
const VALUE = String.raw`request\.(?:json|form|get_json|data|POST|FILES)\b`;
/** The body as bytes: read this way it is only carried until something parses it (Starlette and Flask are asked for it, Django holds it). */
const BYTES = String.raw`request\.(?:body\b\(?|get_data\(|read\()`;
/** The body's fields by name: the mappings a test may be made on without taking a value. */
const FIELDS = String.raw`request\.(?:POST|FILES|data|form|json)\b`;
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
const DECLARED = /\b(?:Form|File|Body)\(|:\s*(?:[\w[\]., ]*\b)?UploadFile\b/;

/** A body declared as any object or list at all (`data: dict = Body(...)`): FastAPI hands it over as it came. */
const DECLARED_LOOSE = /(\w+)\s*:\s*(?:Annotated\[\s*)?(?:dict|Dict|Any|list|List|object|Mapping)\b(?:\[[^\]]*\])?(?:\s*\|\s*None)?\s*[,=]\s*(?:\w+\.)?Body\(/g;

/** What checks a value it is given: a schema's own methods, and a function named for it (`validate_team`, `_parse_update`). */
const SCHEMA_CHECK = String.raw`\.(?:model_validate(?:_json|_strings)?|validate(?:_python|_json|_strings)?|parse_obj|parse_raw)`;
const NAMED_CHECK = String.raw`\b_*(?:(?:is_)?valid\w*|parse|check|assert|verify|sanitize|ensure|coerce)(?:_\w+)?`;
/** What refuses text that is not of a kind: a conversion to a number or an identifier, a pattern it has to match. */
const KIND_CHECK = String.raw`\b(?:int|float|Decimal|UUID|fullmatch|match)`;
/** What a form or a serializer made of the body is asked, to know whether the body fits (Django, the REST framework, WTForms). */
const OBJECT_CHECK = String.raw`\.(?:is_valid|full_clean|validate|validate_on_submit)\(`;
/** A check is also a type test (`isinstance`) or a comparison with the secret that is expected (`compare_digest`). */
/** Parsing a format gives a value, not a checked one. */
const FORMAT = String.raw`(?!_*parse_(?:qsl?|json|url|date|args)\b)`;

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
  // What a loop takes one by one from a value is given the value's name too
  for (const m of code.matchAll(/^[ \t]*(?:async[ \t]+)?for[ \t]+(\w+)[ \t]+in[ \t]+([^\n:]+):/gm)) found.push({ name: m[1]!, from: m[2]! });
  return found;
}

/** The names a function gives the body and what it takes from it, in as many steps as it does. */
function namesOf(code: string, read: string, from: readonly string[] = []): string[] {
  const assigned = assignments(code);
  const names = new Set<string>(from);
  for (let before = -1; before !== names.size;) {
    before = names.size;
    const known = new RegExp([read, ...[...names].map((n) => String.raw`\b${n}\b`)].join('|'));
    for (const a of assigned) if (known.test(a.from)) names.add(a.name);
  }
  return [...names];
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
  const loose = [...params.matchAll(DECLARED_LOOSE)].map((m) => m[1]!);
  const declared = TYPED_BODY.test(params) || DECLARED.test(params.replace(DECLARED_LOOSE, ''));
  const bytes = namesOf(code, BYTES);
  const given = (names: readonly string[], ...reads: string[]): string => String.raw`\([^()]*?(?:${[...reads, ...names.map((n) => String.raw`\b${n}\b`)].join('|')})`;
  const parsed = new RegExp(String.raw`\b${PARSES}${given(bytes, String.raw`\(?(?:await\s+)?${BYTES}`)}`).test(code);
  const reads = declared || loose.length > 0 || new RegExp(VALUE).test(code) || parsed;
  if (declared || !reads) return { reads, checks: declared };
  const names = namesOf(code, `${VALUE}|${BYTES}`, loose);
  const values = given(names, VALUE, BYTES);
  const checks = [
    `${SCHEMA_CHECK}${values}`, `${FORMAT}${NAMED_CHECK}${values}`, String.raw`\bisinstance${values}`, String.raw`\bcompare_digest${values}`, `${KIND_CHECK}${values}`,
    // A form or a serializer given the body, then asked whether it is valid: in one expression, or by the name it was given
    String.raw`${values}[^()]*\)${OBJECT_CHECK}`,
    ...(names.length > 0 ? [String.raw`\b(?:${names.join('|')})${OBJECT_CHECK}`] : []),
    // A value held against the ones the code allows: a list written in place, or a constant
    ...(names.length > 0 ? [String.raw`\b(?:${names.join('|')})\s+(?:not\s+)?in\s*(?:[(\[{]|[A-Z][A-Z0-9_]+\b)`] : []),
  ].some((check) => new RegExp(check).test(code));
  return { reads, checks };
}
