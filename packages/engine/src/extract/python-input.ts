/**
 * What a Python handler does with the body of the request it answers: whether
 * it reads what is in it, and whether it checks what it read. Read from the
 * handler's own code, its strings and comments left out, following the names
 * it gives the body and what it takes from it.
 */

/** The body as a value: FastAPI's and Flask's ways to read it as JSON or a form. */
const VALUE = String.raw`request\.(?:json|form|get_json|data)\b`;
/** The body as bytes: read this way it is only carried until something parses it. */
const BYTES = String.raw`request\.(?:body|get_data)\(`;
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
const NAMED_CHECK = String.raw`\b_*(?:validate|parse|check|assert|verify|sanitize|ensure|coerce)(?:_\w+)?`;
/** A check is also a type test (`isinstance`) or a comparison with the secret that is expected (`compare_digest`). */
/** Parsing a format gives a value, not a checked one. */
const FORMAT = String.raw`(?!_*parse_(?:qsl?|json|url|date|args)\b)`;

/** The names a function gives the body and what it takes from it, in as many steps as it does. */
function namesOf(code: string, read: string, from: readonly string[] = []): string[] {
  const assigned = [...code.matchAll(/^[ \t]*(\w+)[ \t]*(?::[^=\n]+)?=(?!=)[ \t]*(.+(?:\n(?![ \t]*\w+[ \t]*(?::[^=\n]+)?=(?!=)).*){0,3})/gm)].map((m) => ({ name: m[1]!, from: m[2]! }));
  const names = new Set<string>(from);
  for (let before = -1; before !== names.size;) {
    before = names.size;
    const known = new RegExp([read, ...[...names].map((n) => String.raw`\b${n}\b`)].join('|'));
    for (const a of assigned) if (known.test(a.from.split('\n')[0]!)) names.add(a.name);
  }
  return [...names];
}

/**
 * How a handler treats the body: `reads` when it takes values from it (a
 * proxy that passes its bytes on does not), `checks` when what it declares or
 * its own code refuses a body that does not fit. A check in a function it
 * calls is seen by that function's name only.
 */
export function bodyUse(code: string, params: string): { reads: boolean; checks: boolean } {
  const loose = [...params.matchAll(DECLARED_LOOSE)].map((m) => m[1]!);
  const declared = TYPED_BODY.test(params) || DECLARED.test(params.replace(DECLARED_LOOSE, ''));
  const bytes = namesOf(code, BYTES);
  const given = (names: readonly string[], ...reads: string[]): string => String.raw`\([^()]*?(?:${[...reads, ...names.map((n) => String.raw`\b${n}\b`)].join('|')})`;
  const parsed = new RegExp(String.raw`\b${PARSES}${given(bytes, String.raw`\(?(?:await\s+)?${BYTES}`)}`).test(code);
  const reads = declared || loose.length > 0 || new RegExp(VALUE).test(code) || parsed;
  if (declared || !reads) return { reads, checks: declared };
  const values = given(namesOf(code, `${VALUE}|${BYTES}`, loose), VALUE, BYTES);
  const checks = [`${SCHEMA_CHECK}${values}`, `${FORMAT}${NAMED_CHECK}${values}`, String.raw`\bisinstance${values}`, String.raw`\bcompare_digest${values}`].some((check) => new RegExp(check).test(code));
  return { reads, checks };
}
