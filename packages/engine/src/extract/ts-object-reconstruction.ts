import ts from 'typescript';
import type { FactLocation, ObjectReconstructionFact } from '@recurrsive/core';
import { declarationOf, functionAround, type Binding } from './ts-syntax.js';

interface TypeInfo {
  name: string;
  array: boolean;
}

type TypeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration;

/** The file's top-level interfaces and type aliases by name; a value's name is resolved where it is written (declarationOf). */
interface Declarations {
  types: Map<string, TypeDeclaration[]>;
  /** The type each name of the file holds, kept once known (see `shapesOf`: one answer per name is exact for the same reason). */
  held: WeakMap<Binding, TypeInfo | null>;
}

interface ReconstructionContext {
  declarations: Declarations;
}

interface NamedAssignments {
  target: TypeInfo;
  shape: Set<string>;
  /** `name: value`, and `name` alone for a value of that name. */
  properties: ReadonlyArray<ts.PropertyAssignment | ts.ShorthandPropertyAssignment>;
  names: string[];
}

interface CopiedFields {
  source: string;
  sourceExpression: ts.Identifier;
  names: string[];
}

function entityName(node: ts.EntityName): string {
  return ts.isIdentifier(node) ? node.text : entityName(node.left) + '.' + node.right.text;
}

function expressionName(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    const left = expressionName(node.expression);
    return left === undefined ? undefined : left + '.' + node.name.text;
  }
  return undefined;
}

function propertyName(name: ts.PropertyName | undefined): string | undefined {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return name.text;
  return undefined;
}

function typeReference(node: ts.TypeNode | undefined): TypeInfo | undefined {
  if (!node) return undefined;
  if (ts.isParenthesizedTypeNode(node)) return typeReference(node.type);
  if (!ts.isTypeReferenceNode(node)) return undefined;
  return { name: entityName(node.typeName), array: false };
}

function unwrapExpression(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function add<T>(map: Map<string, T[]>, name: string, value: T): void {
  const held = map.get(name);
  if (held) held.push(value);
  else map.set(name, [value]);
}

function declarationsOf(sf: ts.SourceFile): Declarations {
  const types = new Map<string, TypeDeclaration[]>();
  // Only top-level declarations are resolved. Local/namespace declarations need
  // lexical scope resolution; guessing which one a type name refers to is unsafe.
  for (const st of sf.statements) {
    if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) add(types, st.name.text, st);
  }
  return { types, held: new WeakMap() };
}

function propertyFields(members: readonly ts.TypeElement[]): Set<string> {
  return new Set(members.flatMap((member) => {
    if (!ts.isPropertySignature(member)) return [];
    const name = propertyName(member.name);
    return name === undefined ? [] : [name];
  }));
}

function mergeFields(parts: readonly Set<string>[]): Set<string> {
  return new Set(parts.flatMap((part) => [...part]));
}

function inheritedFields(
  declaration: ts.InterfaceDeclaration,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  const clauses = (declaration.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword);
  const fields: Set<string>[] = [];

  for (const clause of clauses) {
    for (const parent of clause.types) {
      const name = expressionName(parent.expression);
      if (!name) return undefined;
      const inherited = shapeOfNamedType(name, declarations, seen);
      if (!inherited) return undefined;
      fields.push(inherited);
    }
  }
  return mergeFields(fields);
}

function shapeOfInterface(
  declaration: ts.InterfaceDeclaration,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  const own = propertyFields(declaration.members);
  const inherited = inheritedFields(declaration, declarations, seen);
  return inherited ? mergeFields([own, inherited]) : undefined;
}

function shapeOfTypeNode(
  node: ts.TypeNode,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  if (ts.isParenthesizedTypeNode(node)) return shapeOfTypeNode(node.type, declarations, seen);
  if (ts.isTypeLiteralNode(node)) return propertyFields(node.members);
  if (ts.isIntersectionTypeNode(node)) {
    const parts = node.types.map((part) => shapeOfTypeNode(part, declarations, seen));
    return parts.every((part): part is Set<string> => part !== undefined) ? mergeFields(parts) : undefined;
  }
  if (!ts.isTypeReferenceNode(node)) return undefined;
  return shapeOfNamedType(entityName(node.typeName), declarations, seen);
}

function shapeOfDeclaration(
  declaration: TypeDeclaration,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  if (ts.isInterfaceDeclaration(declaration)) return shapeOfInterface(declaration, declarations, seen);
  return shapeOfTypeNode(declaration.type, declarations, seen);
}

/**
 * How many names one question is followed through: a type through the types
 * it is made of, a name through the names it was set from. Past that the
 * answer is "not known", the same on every run, where following further
 * would end on how much stack the process happened to have left.
 */
export const MAX_FOLLOWED = 64;

/**
 * The shape of each named type of a file, kept once known. A type made of
 * the same type twice (`type A = B & B`) would otherwise be read once per
 * way of reaching it, which doubles with every level. One answer per name is
 * exact: a part that is not known makes the whole not known, so a type on a
 * circle is not known from wherever it is asked.
 */
const shapesOf = new WeakMap<Map<string, TypeDeclaration[]>, Map<string, Set<string> | null>>();

function shapeOfNamedType(
  name: string,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  if (seen.has(name) || seen.size >= MAX_FOLLOWED) return undefined;
  const found = declarations.get(name);
  if (!found?.length) return undefined;
  let known = shapesOf.get(declarations);
  if (!known) shapesOf.set(declarations, known = new Map());
  const shape = known.get(name);
  if (shape !== undefined) return shape ?? undefined;

  const next = new Set(seen).add(name);
  const parts = found.map((declaration) => shapeOfDeclaration(declaration, declarations, next));
  const read = parts.every((part): part is Set<string> => part !== undefined) ? mergeFields(parts) : undefined;
  known.set(name, read ?? null);
  return read;
}

function sameTypeInfo(a: TypeInfo | undefined, b: TypeInfo | undefined): a is TypeInfo {
  return a !== undefined && b !== undefined && a.name === b.name && a.array === b.array;
}

/**
 * The named type of what a name holds where it is written: the type its
 * parameter or variable declares, else what its initializer evaluates to. Only
 * the binding the name refers to there answers, never another of the same
 * spelling elsewhere in the file.
 */
function inferIdentifierType(name: ts.Identifier, declarations: Declarations, seen: Set<Binding>): TypeInfo | undefined {
  const binding = declarationOf(name);
  if (!binding || seen.has(binding) || seen.size >= MAX_FOLLOWED) return undefined;
  if (ts.isParameter(binding)) return typeReference(binding.type);
  if (!ts.isVariableDeclaration(binding)) return undefined;
  if (binding.type) return typeReference(binding.type);
  if (!binding.initializer) return undefined;
  const known = declarations.held.get(binding);
  if (known !== undefined) return known ?? undefined;
  const read = inferExpressionType(binding.initializer, declarations, new Set(seen).add(binding));
  declarations.held.set(binding, read ?? null);
  return read;
}

/** The return type a function written in this file declares, for the binding a call's name refers to. */
function declaredReturn(binding: Binding | undefined): ts.TypeNode | undefined {
  // An overload's signature (no body) is one of several: which one a call takes needs the checker
  if (binding && ts.isFunctionDeclaration(binding)) return binding.body ? binding.type : undefined;
  if (!binding || !ts.isVariableDeclaration(binding) || !binding.initializer) return undefined;
  const value = unwrapExpression(binding.initializer);
  return ts.isArrowFunction(value) || ts.isFunctionExpression(value) ? value.type : undefined;
}

function inferCallType(node: ts.CallExpression, declarations: Declarations, seen: Set<Binding>): TypeInfo | undefined {
  if (ts.isPropertyAccessExpression(node.expression)) {
    const method = node.expression.name.text;
    if (method === 'all' && node.typeArguments?.length === 1) {
      const item = typeReference(node.typeArguments[0]);
      return item ? { ...item, array: true } : undefined;
    }
    if (method === 'find') {
      const receiver = inferExpressionType(node.expression.expression, declarations, seen);
      return receiver?.array ? { ...receiver, array: false } : undefined;
    }
  }

  return ts.isIdentifier(node.expression) ? typeReference(declaredReturn(declarationOf(node.expression))) : undefined;
}

function inferExpressionType(
  expression: ts.Expression,
  declarations: Declarations,
  seen: Set<Binding>,
): TypeInfo | undefined {
  const node = unwrapExpression(expression);

  if (ts.isAwaitExpression(node)) return inferExpressionType(node.expression, declarations, seen);
  if (ts.isIdentifier(node)) return inferIdentifierType(node, declarations, seen);
  if (ts.isNewExpression(node)) {
    const name = expressionName(node.expression);
    return name ? { name, array: false } : undefined;
  }
  if (ts.isCallExpression(node)) return inferCallType(node, declarations, seen);

  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    const left = inferExpressionType(node.left, declarations, seen);
    const right = inferExpressionType(node.right, declarations, seen);
    return sameTypeInfo(left, right) ? left : undefined;
  }

  if (ts.isConditionalExpression(node)) {
    const left = inferExpressionType(node.whenTrue, declarations, seen);
    const right = inferExpressionType(node.whenFalse, declarations, seen);
    return sameTypeInfo(left, right) ? left : undefined;
  }
  return undefined;
}

function copiedSource(expression: ts.Expression): ts.Identifier | undefined {
  const node = unwrapExpression(expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    return copiedSource(node.left);
  }
  return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) ? node.expression : undefined;
}

function copiedProperty(expression: ts.Expression): { source: string; field: string } | undefined {
  const node = unwrapExpression(expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    return copiedProperty(node.left);
  }
  if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
  return { source: node.expression.text, field: node.name.text };
}

/** An object written where its type is said: a variable's, or what a function that says what it gives returns. */
function typedObject(node: ts.Node): { type: ts.TypeNode | undefined; object: ts.ObjectLiteralExpression } | undefined {
  const [type, value] = ts.isVariableDeclaration(node) ? [node.type, node.initializer]
    : ts.isReturnStatement(node) ? [functionAround(node)?.type, node.expression]
      : ts.isArrowFunction(node) && !ts.isBlock(node.body) ? [node.type, node.body] : [];
  const object = value && unwrapExpression(value);
  if (!object || !ts.isObjectLiteralExpression(object)) return undefined;
  // What an async function gives is what its promise holds
  const held = type && ts.isTypeReferenceNode(type) && entityName(type.typeName) === 'Promise' ? type.typeArguments?.[0] : type;
  return { type: held, object };
}

function namedAssignments(node: ts.Node, declarations: Declarations): NamedAssignments | undefined {
  const written = typedObject(node);
  if (!written) return undefined;

  const target = typeReference(written.type);
  if (!target || target.array) return undefined;

  const shape = shapeOfNamedType(target.name, declarations.types, new Set());
  if (!shape) return undefined;

  const { properties } = written.object;
  const assignments = properties.filter((p) => ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p));
  if (assignments.length !== properties.length) return undefined;

  const names = assignments.map((property) => propertyName(property.name));
  if (names.some((name) => name === undefined)) return undefined;

  return { target, shape, properties: assignments, names: names as string[] };
}

/** What a property of the object copies; a value given by its name alone is one of the code's own. */
const copiedIn = (property: NamedAssignments['properties'][number]): { source: string; field: string } | undefined =>
  (ts.isPropertyAssignment(property) ? copiedProperty(property.initializer) : undefined);

function copiedFields(assignments: NamedAssignments): CopiedFields | undefined {
  const copied = assignments.properties.flatMap((property, index) => {
    const name = assignments.names[index]!;
    const source = copiedIn(property);
    return source && source.field === name ? [{ name, source: source.source }] : [];
  });
  const sources = [...new Set(copied.map((field) => field.source))];
  if (sources.length !== 1) return undefined;

  const source = sources[0]!;
  const sourceProperty = assignments.properties.find((property) => copiedIn(property)?.source === source);
  const sourceExpression = sourceProperty && ts.isPropertyAssignment(sourceProperty) ? copiedSource(sourceProperty.initializer) : undefined;
  if (!sourceExpression) return undefined;

  return { source, sourceExpression, names: copied.map((field) => field.name) };
}

function reconstructionFor(
  node: ts.Node,
  context: ReconstructionContext,
  loc: (node: ts.Node) => FactLocation,
): ObjectReconstructionFact | undefined {
  const assignment = namedAssignments(node, context.declarations);
  if (!assignment || assignment.properties.length === 0) return undefined;
  if (new Set(assignment.names).size !== assignment.names.length) return undefined;

  const copied = copiedFields(assignment);
  if (!copied || copied.names.length < 3 || copied.names.length / assignment.properties.length < 0.6) return undefined;

  const sourceType = inferExpressionType(copied.sourceExpression, context.declarations, new Set());
  if (!sameTypeInfo(sourceType, assignment.target)) return undefined;

  const omitted = [...assignment.shape].filter((field) => !assignment.names.includes(field)).sort();
  if (omitted.length === 0) return undefined;

  return {
    typeName: assignment.target.name,
    source: copied.source,
    copiedFields: [...new Set(copied.names)].sort(),
    omittedFields: omitted,
    loc: loc(assignment.properties[0]!.parent),
  };
}

/**
 * Finds local, statically provable copies of a typed record that enumerate
 * most of its fields but omit others. It deliberately leaves imported types,
 * unresolved source types, spreads and cross-file inference to other tools.
 */
export function extractObjectReconstructions(
  sf: ts.SourceFile,
  loc: (node: ts.Node) => FactLocation,
): ObjectReconstructionFact[] {
  const context: ReconstructionContext = { declarations: declarationsOf(sf) };
  const findings: ObjectReconstructionFact[] = [];

  const visit = (node: ts.Node): void => {
    const fact = reconstructionFor(node, context, loc);
    if (fact) findings.push(fact);
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return findings;
}
