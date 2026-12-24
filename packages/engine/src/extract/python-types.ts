/**
 * What a Python file's annotations say of its values. A framework that makes
 * a value of a request by its annotation (FastAPI, pydantic) refuses one
 * that does not fit, so a parameter or a field typed as a number is one.
 */

import { addUnder } from '@recurrsive/core';
import type { SymbolFact } from '@recurrsive/core';
import { isPlainPattern } from './carried-values.js';
import type { SyntaxNode } from './syntax-tree.js';
import { keywordArguments, positional, strValue } from './python-syntax.js';

/** Types whose values are never text someone chose. */
const NEVER_TEXT = new Set([
  'int', 'float', 'bool', 'complex', 'None', 'date', 'datetime', 'time', 'timedelta', 'Decimal', 'IPv4Address', 'IPv6Address',
  'UUID', 'UUID1', 'UUID3', 'UUID4', 'UUID5', 'PositiveInt', 'NegativeInt', 'NonNegativeInt', 'NonPositiveInt', 'StrictInt', 'StrictFloat', 'StrictBool',
  'PositiveFloat', 'NonNegativeFloat', 'conint', 'confloat', 'condecimal', 'Literal',
]);
/** Types that say how a value of another type is had: what they hold is what matters. */
const WRAPPERS = new Set(['Optional', 'Union', 'Annotated', 'List', 'list', 'Set', 'set', 'Sequence', 'Iterable', 'Tuple', 'tuple', 'FrozenSet', 'frozenset', 'Required', 'NotRequired', 'ClassVar', 'Final', 'Awaitable', 'Type', 'type']);
/** What of a wrapper is not a type: the notes after an `Annotated` type. */
const FIRST_ONLY = new Set(['Annotated']);
/** Types that are the language's or a framework's, and name no class of a project. */
const PLAIN = new Set([
  'str', 'bytes', 'dict', 'Dict', 'Any', 'object', 'Mapping', 'Callable', ...NEVER_TEXT, ...WRAPPERS,
  // Text of a kind, as pydantic and FastAPI name it: still text someone chose
  'EmailStr', 'NameEmail', 'SecretStr', 'StrictStr', 'constr', 'AnyUrl', 'AnyHttpUrl', 'HttpUrl', 'FileUrl', 'Json', 'UploadFile',
]);

/** Of the wrappers, those that hold several of the type. */
const HOLDS_SEVERAL = new Set(['List', 'list', 'Set', 'set', 'Sequence', 'Iterable', 'Tuple', 'tuple', 'FrozenSet', 'frozenset']);

/** What the file declares at its top level under a name: a type kept there (`SortBy = Literal["name", "id"]`) is what it stands for. */
export type Declared = (name: string) => SyntaxNode | undefined;
/** A type kept under a name is followed through this many names. */
const MOST_ALIASES = 4;

/** The last of a dotted name. */
const last = (name: string): string => name.slice(name.lastIndexOf('.') + 1);

/** What a name kept for a type stands for, as an expression; undefined for a class, and for what is no type. */
function aliased(name: string, declared: Declared): SyntaxNode | undefined {
  const kept = declared(name);
  return kept && ['subscript', 'binary_operator', 'identifier', 'attribute'].includes(kept.type) || (kept?.type === 'call' && /(^|\.)con[a-z]+$/.test(kept.childForFieldName('function')?.text ?? '')) ? kept : undefined;
}

/** What a type is made of, wrappers taken off: the names it may be, as they are written (`int`, `uuid.UUID`, `schemas.Order`). */
function namesIn(type: SyntaxNode, declared: Declared, deep = MOST_ALIASES): string[] {
  const inner = (n: SyntaxNode): string[] => namesIn(n, declared, deep);
  switch (type.type) {
    case 'type':
      return type.namedChildren.flatMap(inner);
    case 'identifier': {
      const kept = deep > 0 && !PLAIN.has(type.text) ? aliased(type.text, declared) : undefined;
      return kept ? namesIn(kept, declared, deep - 1) : [type.text];
    }
    case 'none':
      return ['None'];
    case 'attribute':
    case 'member_type':
      return [type.text];
    case 'binary_operator':
    case 'union_type':
      return type.namedChildren.flatMap(inner);
    case 'subscript':
    case 'generic_type': {
      const [outer, ...within] = type.namedChildren;
      const whole = outer?.text ?? '';
      const name = last(whole);
      if (!WRAPPERS.has(name)) return [whole];
      const given = within.flatMap((n) => (n.type === 'type_parameter' ? [...n.namedChildren] : [n]));
      return (FIRST_ONLY.has(name) ? given.slice(0, 1) : given).flatMap(inner);
    }
    case 'string': // a name written before the class is (`"Item"`)
      return [type.namedChildren.find((c) => c.type === 'string_content')?.text ?? ''];
    case 'call': // `conint(gt=0)`
      return inner(type.childForFieldName('function') ?? type.namedChildren[0]!);
    default:
      return [''];
  }
}

const nothing: Declared = () => undefined;

/** Whether a type's values are never text someone chose: a number, a flag, a date, one of the words it lists. */
export function neverText(type: SyntaxNode | null | undefined, declared = nothing): boolean {
  if (!type) return false;
  const names = namesIn(type, declared);
  return names.length > 0 && names.every((n) => NEVER_TEXT.has(last(n))) && names.some((n) => n !== 'None');
}

/** The class of the project's, or of a package's, a type names, as it is written (`Order`, `schemas.Order`); undefined for the language's own types. */
export function classIn(type: SyntaxNode | null | undefined, declared = nothing): string | undefined {
  return type ? namesIn(type, declared).find((n) => /^[A-Za-z_][\w.]*$/.test(n) && !PLAIN.has(last(n))) : undefined;
}

/** Whether a type's values are lists of what it names (`list[Order]`, `Sequence[Order] | None`). */
function holdsSeveral(type: SyntaxNode | null | undefined): boolean {
  if (!type) return false;
  if (type.type === 'type' || type.type === 'union_type' || type.type === 'binary_operator') return type.namedChildren.some(holdsSeveral);
  if (type.type !== 'subscript' && type.type !== 'generic_type') return false;
  const [outer, ...inner] = type.namedChildren;
  const name = last(outer?.text ?? '');
  return HOLDS_SEVERAL.has(name) || (WRAPPERS.has(name) && inner.flatMap((n) => (n.type === 'type_parameter' ? [...n.namedChildren] : [n])).some(holdsSeveral));
}

/** A parameter a function declares: its name, its type and its default. */
export interface Parameter {
  name: string;
  type: SyntaxNode | null;
  value: SyntaxNode | null;
  node: SyntaxNode;
}

/** The parameters of a function a value can be handed as, in order; those that take what is left (`*args`, `**options`) are not among them. */
export function parametersOf(fn: SyntaxNode): Parameter[] {
  const out: Parameter[] = [];
  for (const node of fn.childForFieldName('parameters')?.namedChildren ?? []) {
    if (node.type === 'identifier') out.push({ name: node.text, type: null, value: null, node });
    else if (node.type === 'typed_parameter') {
      const name = node.namedChildren[0];
      if (name?.type === 'identifier') out.push({ name: name.text, type: node.childForFieldName('type'), value: null, node });
    } else if (node.type === 'default_parameter' || node.type === 'typed_default_parameter') {
      const name = node.childForFieldName('name');
      if (name?.type === 'identifier') out.push({ name: name.text, type: node.childForFieldName('type'), value: node.childForFieldName('value'), node });
    }
  }
  return out;
}

/** Whether a decorator of a function has this name (`@staticmethod`). */
function decoratedAs(fn: SyntaxNode, name: string): boolean {
  return fn.parent?.type === 'decorated_definition' && fn.parent.namedChildren.some((d) => d.type === 'decorator' && d.namedChildren[0]?.text === name);
}

/** The class a function is a method of, or undefined. */
function classAround(fn: SyntaxNode): SyntaxNode | undefined {
  const holder = fn.parent?.type === 'decorated_definition' ? fn.parent.parent : fn.parent;
  return holder?.type === 'block' && holder.parent?.type === 'class_definition' ? holder.parent : undefined;
}

/** What a method calls the object, or the class, it is called on; undefined for a function, and for a method called on neither. */
export function ownName(fn: SyntaxNode): string | undefined {
  return classAround(fn) && !decoratedAs(fn, 'staticmethod') ? parametersOf(fn)[0]?.name : undefined;
}

/** What a function is handed by whoever calls it: its parameters, without the object a method is called on. */
export function handedParameters(fn: SyntaxNode): Parameter[] {
  const own = ownName(fn);
  const all = parametersOf(fn);
  return own !== undefined && all[0]?.name === own ? all.slice(1) : all;
}

/** Whether a call says a parameter is filled by another function (`Depends(get_db)`). */
const isDependency = (e: SyntaxNode | null | undefined): boolean => e?.type === 'call' && /(^|\.)(Depends|Security)$/.test(e.childForFieldName('function')?.text ?? '');

/** The call that says which function fills a parameter: its default, or a note of its type (`Annotated[Session, Depends(get_db)]`), also when either is kept under a name. */
export function dependencyOf(p: Parameter, declared: Declared): SyntaxNode | undefined {
  const kept = p.value?.type === 'identifier' ? declared(p.value.text) : p.value;
  if (kept && isDependency(kept)) return kept;
  const find = (n: SyntaxNode | null | undefined, deep: number): SyntaxNode | undefined => {
    if (!n || isDependency(n)) return n ?? undefined;
    if (n.type === 'identifier') return deep > 0 ? find(aliased(n.text, declared), deep - 1) : undefined;
    for (const child of n.namedChildren) { const found = find(child, deep); if (found) return found; }
    return undefined;
  };
  return find(p.type, MOST_ALIASES);
}

/** What a framework hands a function that is not of the request's own data. */
const FRAMEWORK_TYPES = /(^|\.)(Request|HttpRequest|Response|HTTPConnection|WebSocket|BackgroundTasks|SecurityScopes|Session|AsyncSession|Connection|AsyncConnection|Cursor|Engine)$/;

/** Whether a default is an object the code already has (`service: Orders = order_service`): what a request sends is none. */
const isKeptObject = (p: Parameter, declared: Declared): boolean => (p.value?.type === 'identifier' || p.value?.type === 'attribute') && classIn(p.type, declared) !== undefined;

/** Whether a parameter is never text someone chose: a number, a flag, what another function fills, a framework's own object. */
export const isPlain = (p: Parameter, declared: Declared): boolean => dependencyOf(p, declared) !== undefined || isKeptObject(p, declared) || neverText(p.type, declared) || neverTextByDefault(p.value) || FRAMEWORK_TYPES.test(classIn(p.type, declared) ?? '');

/** Whether a default says a parameter is a number or a flag (`limit=20`, `desc=False`). */
const neverTextByDefault = (e: SyntaxNode | null): boolean => e !== null && ['integer', 'float', 'true', 'false'].includes(e.type);

type Field = NonNullable<SymbolFact['fields']>[number];

/** What a class or a function declares of its values, for whoever calls it from another file. */
export function declaredTypes(node: SyntaxNode, declared: Declared): Pick<SymbolFact, 'parameters' | 'returns' | 'fields' | 'enumerates' | 'extends' | 'ownText' | 'takesAnyName'> {
  if (node.type === 'function_definition') {
    const parameters = handedParameters(node).map((p) => {
      const type = classIn(p.type, declared);
      return { name: p.name, ...(isPlain(p, declared) ? { plain: true as const } : type ? { type, ...(holdsSeveral(p.type) ? { list: true as const } : {}) } : {}) };
    });
    const gives = node.childForFieldName('return_type');
    const returns = holdsSeveral(gives) ? undefined : classIn(gives, declared);
    return { ...(parameters.length > 0 ? { parameters } : {}), ...(returns !== undefined ? { returns } : {}) };
  }
  const bases = node.childForFieldName('superclasses')?.namedChildren.filter((b) => b.type !== 'keyword_argument') ?? [];
  const enumerates = bases.some((b) => /(^|\.)(\w*Enum|Flag|IntFlag)$/.test(b.text));
  const statements = node.childForFieldName('body')?.namedChildren ?? [];
  const checked = checkedBy(statements);
  const fields = statements.flatMap((st): Field[] => {
    const field = st.type === 'expression_statement' && st.namedChildren[0]?.type === 'assignment' ? st.namedChildren[0] : undefined;
    const name = field?.childForFieldName('left');
    const type = field?.childForFieldName('type');
    if (!field || name?.type !== 'identifier' || !type) return [];
    if (neverText(type, declared) || isShaped(type, field.childForFieldName('right'), declared)) return [{ name: name.text, plain: true }];
    const named = classIn(type, declared);
    const by = checked.get(name.text);
    if (!named && !by) return [];
    return [{ name: name.text, ...(named ? { type: named } : {}), ...(holdsSeveral(type) ? { list: true as const } : {}), ...(by ? { checkedBy: by } : {}) }];
  });
  const names = bases.filter((b) => b.type === 'identifier' || b.type === 'attribute').map((b) => b.text);
  return { ...(names.length > 0 ? { extends: names } : {}), // made of a value, it is one of those it lists
    ...(enumerates ? { enumerates: true as const, ownText: [''] } : {}), ...(fields.length > 0 ? { fields } : {}), ...(statements.some((st) => ALLOWS_ANY_NAME.test(st.text)) ? { takesAnyName: true as const } : {}) };
}

/** `model_config = ConfigDict(extra="allow")`, `class Config: extra = "allow"`. */
const ALLOWS_ANY_NAME = /^(model_config|class Config)\b[^]{0,400}extra["']?\s*[=:]\s*(["']allow["']|Extra\.allow)/;

/** The methods a class checks its fields with, by the field: pydantic's `@field_validator("sort")`. */
function checkedBy(statements: readonly SyntaxNode[]): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const st of statements) {
    if (st.type !== 'decorated_definition') continue;
    const name = st.childForFieldName('definition')?.childForFieldName('name')?.text;
    for (const d of st.namedChildren) {
      const call = d.type === 'decorator' && d.namedChildren[0]?.type === 'call' ? d.namedChildren[0] : undefined;
      if (name === undefined || !call || !/^(pydantic\.)?(field_validator|validator)$/.test(call.childForFieldName('function')?.text ?? '')) continue;
      for (const field of positional(call)) { const named = strValue(field); if (named !== undefined) addUnder(by, named, name); }
    }
  }
  return by;
}

/** Notes of a type, or a default, that say what a text may be: `Query(pattern=…)`, `Field(regex=…)`, `StringConstraints(pattern=…)`. */
function patternIn(e: SyntaxNode | null | undefined, declared: Declared, deep = MOST_ALIASES): SyntaxNode | undefined {
  if (!e) return undefined;
  if (e.type === 'identifier') { const kept = deep > 0 ? aliased(e.text, declared) : undefined; return kept && patternIn(kept, declared, deep - 1); }
  const said = e.type === 'call' ? keywordArguments(e) : undefined;
  if (said) return said.get('pattern') ?? said.get('regex');
  for (const child of e.namedChildren) { const found = patternIn(child, declared, deep); if (found) return found; }
  return undefined;
}

/** What a pattern written for a parameter says it may be (`Query(pattern="^[a-z]+$")`, as its default or a note of its type), as the code writes it. */
export const patternOf = (p: Parameter, declared: Declared): SyntaxNode | undefined => patternIn(p.value?.type === 'call' ? p.value : undefined, declared) ?? patternIn(p.type, declared);

/** Whether a field's type, or its default, holds it to a pattern of plain characters. */
function isShaped(type: SyntaxNode, value: SyntaxNode | null, declared: Declared): boolean {
  const pattern = patternIn(value?.type === 'call' ? value : undefined, declared) ?? patternIn(type, declared);
  return pattern !== undefined && isPlainPattern(strValue(pattern.type === 'identifier' ? declared(pattern.text) : pattern), true);
}
