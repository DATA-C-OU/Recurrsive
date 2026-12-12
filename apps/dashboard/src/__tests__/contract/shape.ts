/**
 * Whether a JSON value is what a TypeScript type says it is, read with the
 * compiler's own type checker: every property the type requires is there,
 * each with the kind of value its type allows (a literal among its values, a
 * string, a number, a list of what its elements are, `null` only where the
 * type allows it). A property the type does not declare is not a mismatch:
 * the server may answer more than a page reads. `unknown` and `any` accept
 * anything, so they say nothing; a type that holds one is only as checked as
 * the rest of it.
 */

import ts from 'typescript';

export interface Mismatch {
  /** Where in the value, as `$.data[0].status`. */
  path: string;
  /** What the type allows there. */
  expected: string;
  /** What the value holds there. */
  actual: string;
}

const MAX_DEPTH = 16;
/** Elements of a list checked: enough to meet each kind a list holds, without walking thousands. */
const MAX_ELEMENTS = 25;

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'missing';
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'string') return JSON.stringify(value.length > 60 ? `${value.slice(0, 57)}...` : value);
  if (typeof value === 'object') return 'an object';
  return `${typeof value} ${String(value)}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The mismatches between `value` and `type` (none: the value is one of the type's values). */
export function mismatches(checker: ts.TypeChecker, type: ts.Type, value: unknown, path = '$', depth = 0): Mismatch[] {
  const flags = type.flags;
  const expected = (): string => checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias);
  const wrong = (): Mismatch[] => [{ path, expected: expected(), actual: describe(value) }];

  if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return [];
  if (depth > MAX_DEPTH) return [];

  if (type.isUnion()) {
    const tried = type.types.map((member) => ({ member, found: mismatches(checker, member, value, path, depth) }));
    if (tried.some((t) => t.found.length === 0)) return [];
    // A value of the union's kind (an object, or the one kind besides null) is judged against its nearest member; any other is the union's
    const kinds = tried.filter((t) => !(t.member.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)));
    if (kinds.length === 1 || (isObject(value) && kinds.length > 0)) return kinds.reduce((a, b) => (b.found.length < a.found.length ? b : a)).found;
    return wrong();
  }
  if (type.isIntersection()) return type.types.flatMap((member) => mismatches(checker, member, value, path, depth));

  if (flags & ts.TypeFlags.Null) return value === null ? [] : wrong();
  if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return value === undefined ? [] : wrong();
  if (type.isStringLiteral()) return value === type.value ? [] : wrong();
  if (type.isNumberLiteral()) return value === type.value ? [] : wrong();
  if (flags & ts.TypeFlags.BooleanLiteral) return value === (checker.typeToString(type) === 'true') ? [] : wrong();
  if (flags & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral | ts.TypeFlags.StringMapping)) return typeof value === 'string' ? [] : wrong();
  if (flags & ts.TypeFlags.Number) return typeof value === 'number' ? [] : wrong();
  if (flags & ts.TypeFlags.Boolean) return typeof value === 'boolean' ? [] : wrong();

  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    if (!Array.isArray(value)) return wrong();
    const args = checker.getTypeArguments(type as ts.TypeReference);
    return value.slice(0, MAX_ELEMENTS).flatMap((element, i) => {
      const elementType = checker.isTupleType(type) ? args[i] : args[0];
      return elementType ? mismatches(checker, elementType, element, `${path}[${i}]`, depth + 1) : [];
    });
  }

  if (flags & ts.TypeFlags.Object || flags & ts.TypeFlags.NonPrimitive) {
    if (!isObject(value)) return wrong();
    const out: Mismatch[] = [];
    const declared = new Set<string>();
    for (const property of checker.getPropertiesOfType(type)) {
      const name = property.getName();
      declared.add(name);
      const propertyType = checker.getTypeOfSymbol(property);
      if (propertyType.getCallSignatures().length > 0) continue; // a method is not data
      const optional = (property.flags & ts.SymbolFlags.Optional) !== 0;
      if (!(name in value) || value[name] === undefined) {
        if (!optional) out.push({ path: `${path}.${name}`, expected: checker.typeToString(propertyType), actual: 'missing' });
        continue;
      }
      out.push(...mismatches(checker, propertyType, value[name], `${path}.${name}`, depth + 1));
    }
    // Record<string, T>: every other key's value is a T
    const index = checker.getIndexInfoOfType(type, ts.IndexKind.String);
    if (index) {
      for (const [key, entry] of Object.entries(value).slice(0, MAX_ELEMENTS)) {
        if (!declared.has(key)) out.push(...mismatches(checker, index.type, entry, `${path}[${JSON.stringify(key)}]`, depth + 1));
      }
    }
    return out;
  }
  return [];
}

/** A program over the dashboard's sources, with its own compiler options (the `@/` alias included). */
export function dashboardProgram(root: string, entry: string): ts.Program {
  const configPath = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json');
  if (!configPath) throw new Error(`No tsconfig.json under ${root}`);
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  return ts.createProgram([entry], { ...parsed.options, noEmit: true, incremental: false });
}

/**
 * The type each exported function of a module resolves to (its `Promise<T>`'s
 * `T`), by the function's name.
 */
export function resolvedTypes(program: ts.Program, entry: string): Map<string, ts.Type> {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  if (!source) throw new Error(`${entry} is not in the program`);
  const exports = checker.getSymbolAtLocation(source);
  if (!exports) throw new Error(`${entry} has no exports`);
  const types = new Map<string, ts.Type>();
  for (const exported of checker.getExportsOfModule(exports)) {
    const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    if (!(symbol.flags & ts.SymbolFlags.Function)) continue;
    const signature = checker.getTypeOfSymbol(symbol).getCallSignatures()[0];
    if (!signature) continue;
    const returned = checker.getReturnTypeOfSignature(signature);
    types.set(exported.getName(), checker.getAwaitedType(returned) ?? returned);
  }
  return types;
}
