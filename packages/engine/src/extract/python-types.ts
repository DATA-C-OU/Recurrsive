/**
 * What a Python file's annotations say of its values. A framework that makes
 * a value of a request by its annotation (FastAPI, pydantic) refuses one
 * that does not fit, so a parameter or a field typed as a number is one.
 */

import type { SymbolFact } from '@recurrsive/core';
import type { PyNode } from './python-tree.js';
import { keywordArguments } from './python-syntax.js';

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

/** The last of a dotted name. */
const last = (name: string): string => name.slice(name.lastIndexOf('.') + 1);

/** What a type is made of, wrappers taken off: the names it may be, as they are written (`int`, `uuid.UUID`, `schemas.Order`). */
function namesIn(type: PyNode): string[] {
  switch (type.type) {
    case 'type':
      return type.namedChildren.flatMap(namesIn);
    case 'identifier':
      return [type.text];
    case 'none':
      return ['None'];
    case 'attribute':
    case 'member_type':
      return [type.text];
    case 'binary_operator':
    case 'union_type':
      return type.namedChildren.flatMap(namesIn);
    case 'subscript':
    case 'generic_type': {
      const [outer, ...inner] = type.namedChildren;
      const whole = outer ? namesIn(outer)[0] ?? '' : '';
      const name = last(whole);
      if (!WRAPPERS.has(name)) return [whole];
      const given = inner.flatMap((n) => (n.type === 'type_parameter' ? [...n.namedChildren] : [n]));
      return (FIRST_ONLY.has(name) ? given.slice(0, 1) : given).flatMap(namesIn);
    }
    case 'string': // a name written before the class is (`"Item"`)
      return [type.namedChildren.find((c) => c.type === 'string_content')?.text ?? ''];
    case 'call': // `conint(gt=0)`
      return namesIn(type.childForFieldName('function') ?? type.namedChildren[0]!);
    default:
      return [''];
  }
}

/** Whether a type's values are never text someone chose: a number, a flag, a date, one of the words it lists. */
export function neverText(type: PyNode | null | undefined): boolean {
  if (!type) return false;
  const names = namesIn(type);
  return names.length > 0 && names.every((n) => NEVER_TEXT.has(last(n))) && names.some((n) => n !== 'None');
}

/** The class of the project's, or of a package's, a type names, as it is written (`Order`, `schemas.Order`); undefined for the language's own types. */
export function classIn(type: PyNode | null | undefined): string | undefined {
  return type ? namesIn(type).find((n) => /^[A-Za-z_][\w.]*$/.test(n) && !PLAIN.has(last(n))) : undefined;
}

/** A parameter a function declares: its name, its type and its default. */
export interface Parameter {
  name: string;
  type: PyNode | null;
  value: PyNode | null;
  node: PyNode;
}

/** The parameters of a function a value can be handed as, in order; those that take what is left (`*args`, `**options`) are not among them. */
export function parametersOf(fn: PyNode): Parameter[] {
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
function decoratedAs(fn: PyNode, name: string): boolean {
  return fn.parent?.type === 'decorated_definition' && fn.parent.namedChildren.some((d) => d.type === 'decorator' && d.namedChildren[0]?.text === name);
}

/** The class a function is a method of, or undefined. */
function classAround(fn: PyNode): PyNode | undefined {
  const holder = fn.parent?.type === 'decorated_definition' ? fn.parent.parent : fn.parent;
  return holder?.type === 'block' && holder.parent?.type === 'class_definition' ? holder.parent : undefined;
}

/** What a method calls the object, or the class, it is called on; undefined for a function, and for a method called on neither. */
export function ownName(fn: PyNode): string | undefined {
  return classAround(fn) && !decoratedAs(fn, 'staticmethod') ? parametersOf(fn)[0]?.name : undefined;
}

/** What a function is handed by whoever calls it: its parameters, without the object a method is called on. */
export function handedParameters(fn: PyNode): Parameter[] {
  const own = ownName(fn);
  const all = parametersOf(fn);
  return own !== undefined && all[0]?.name === own ? all.slice(1) : all;
}

/** Whether a call says a parameter is filled by another function (`Depends(get_db)`). */
const isDependency = (e: PyNode | null | undefined): boolean => e?.type === 'call' && /(^|\.)(Depends|Security)$/.test(e.childForFieldName('function')?.text ?? '');

/** The call that says which function fills a parameter: its default, or a note of its type (`Annotated[Session, Depends(get_db)]`). */
export function dependencyOf(p: Parameter): PyNode | undefined {
  if (p.value && isDependency(p.value)) return p.value;
  const find = (n: PyNode | null): PyNode | undefined => {
    if (!n) return undefined;
    if (isDependency(n)) return n;
    for (const child of n.namedChildren) { const found = find(child); if (found) return found; }
    return undefined;
  };
  return p.type?.text.includes('Annotated') ? find(p.type) : undefined;
}

/** What a framework hands a function that is not of the request's own data. */
const FRAMEWORK_TYPES = /(^|\.)(Request|HttpRequest|Response|HTTPConnection|WebSocket|BackgroundTasks|SecurityScopes|Session|AsyncSession|Connection|AsyncConnection|Cursor|Engine)$/;

/** Whether a parameter is never text someone chose: a number, a flag, what another function fills, a framework's own object. */
export const isPlain = (p: Parameter): boolean => dependencyOf(p) !== undefined || neverText(p.type) || neverTextByDefault(p.value) || FRAMEWORK_TYPES.test(classIn(p.type) ?? '');

/** Whether a default says a parameter is a number or a flag (`limit=20`, `desc=False`). */
const neverTextByDefault = (e: PyNode | null): boolean => e !== null && ['integer', 'float', 'true', 'false'].includes(e.type);

/** What a class or a function declares of its values, for whoever calls it from another file. */
export function declaredTypes(node: PyNode): Pick<SymbolFact, 'parameters' | 'fields' | 'enumerates' | 'extends' | 'ownText'> {
  if (node.type === 'function_definition') {
    const parameters = handedParameters(node).map((p) => {
      const type = classIn(p.type);
      return { name: p.name, ...(isPlain(p) ? { plain: true as const } : type ? { type } : {}) };
    });
    return parameters.length > 0 ? { parameters } : {};
  }
  const bases = node.childForFieldName('superclasses')?.namedChildren.filter((b) => b.type !== 'keyword_argument') ?? [];
  const enumerates = bases.some((b) => /(^|\.)(\w*Enum|Flag|IntFlag)$/.test(b.text));
  const fields = (node.childForFieldName('body')?.namedChildren ?? []).flatMap((st): NonNullable<SymbolFact['fields']> => {
    const field = st.type === 'expression_statement' && st.namedChildren[0]?.type === 'assignment' ? st.namedChildren[0] : undefined;
    const name = field?.childForFieldName('left');
    const type = field?.childForFieldName('type');
    if (name?.type !== 'identifier' || !type) return [];
    if (neverText(type)) return [{ name: name.text, plain: true }];
    const named = classIn(type);
    return named ? [{ name: name.text, type: named }] : [];
  });
  const names = bases.filter((b) => b.type === 'identifier' || b.type === 'attribute').map((b) => b.text);
  return { ...(names.length > 0 ? { extends: names } : {}), // made of a value, it is one of those it lists
    ...(enumerates ? { enumerates: true as const, ownText: [''] } : {}), ...(fields.length > 0 ? { fields } : {}) };
}

/** What a pattern written for a parameter says it may be (`Query(pattern="^[a-z]+$")`), as the code writes it. */
export function patternOf(p: Parameter): PyNode | undefined {
  const said = p.value?.type === 'call' ? keywordArguments(p.value) : undefined;
  return said?.get('pattern') ?? said?.get('regex');
}
