import ts from 'typescript';
import type { FactLocation, ObjectReconstructionFact } from '@recurrsive/core';

interface TypeInfo {
  name: string;
  array: boolean;
}

type TypeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration;
type VariableDeclaration = ts.VariableDeclaration | ts.ParameterDeclaration;

interface Declarations {
  types: Map<string, TypeDeclaration[]>;
  variables: Map<string, VariableDeclaration[]>;
  returns: Map<string, ts.TypeNode[]>;
}

interface ReconstructionContext {
  declarations: Declarations;
}

interface NamedAssignments {
  target: TypeInfo;
  shape: Set<string>;
  properties: readonly ts.PropertyAssignment[];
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
  map.set(name, [...(map.get(name) ?? []), value]);
}

function declarationsOf(sf: ts.SourceFile): Declarations {
  const declarations: Declarations = {
    types: new Map(),
    variables: new Map(),
    returns: new Map(),
  };

  const visit = (node: ts.Node): void => {
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && node.parent === sf) {
      // Only top-level declarations are resolved. Local/namespace declarations need
      // lexical scope resolution; guessing which one a type name refers to is unsafe.
      add(declarations.types, node.name.text, node);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      add(declarations.variables, node.name.text, node);
      if (node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) && node.initializer.type) {
        add(declarations.returns, node.name.text, node.initializer.type);
      }
    } else if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      add(declarations.variables, node.name.text, node);
    } else if (ts.isFunctionDeclaration(node) && node.name && node.type) {
      add(declarations.returns, node.name.text, node.type);
    } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.type) {
      add(declarations.returns, node.name.text, node.type);
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return declarations;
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

function shapeOfNamedType(
  name: string,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  if (seen.has(name)) return undefined;
  const found = declarations.get(name);
  if (!found?.length) return undefined;

  const next = new Set(seen).add(name);
  const parts = found.map((declaration) => shapeOfDeclaration(declaration, declarations, next));
  return parts.every((part): part is Set<string> => part !== undefined) ? mergeFields(parts) : undefined;
}

function sameTypeInfo(a: TypeInfo | undefined, b: TypeInfo | undefined): a is TypeInfo {
  return a !== undefined && b !== undefined && a.name === b.name && a.array === b.array;
}

function inferDeclarationType(
  declaration: VariableDeclaration,
  declarations: Declarations,
  seen: Set<string>,
): TypeInfo | undefined {
  const annotated = typeReference(declaration.type);
  if (annotated) return annotated;
  if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
  return inferExpressionType(declaration.initializer, declarations, new Set(seen));
}

function inferIdentifierType(
  name: string,
  declarations: Declarations,
  seen: Set<string>,
): TypeInfo | undefined {
  if (seen.has(name)) return undefined;
  const candidates = declarations.variables.get(name);
  if (!candidates?.length) return undefined;

  const next = new Set(seen).add(name);
  const inferred = candidates.map((declaration) => inferDeclarationType(declaration, declarations, next));
  const first = inferred[0];
  return first && inferred.every((item) => sameTypeInfo(item, first)) ? first : undefined;
}

function inferCallType(node: ts.CallExpression, declarations: Declarations, seen: Set<string>): TypeInfo | undefined {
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

  if (ts.isIdentifier(node.expression)) {
    const signatures = declarations.returns.get(node.expression.text);
    return signatures?.length === 1 ? typeReference(signatures[0]) : undefined;
  }
  return undefined;
}

function inferExpressionType(
  expression: ts.Expression,
  declarations: Declarations,
  seen: Set<string>,
): TypeInfo | undefined {
  const node = unwrapExpression(expression);

  if (ts.isAwaitExpression(node)) return inferExpressionType(node.expression, declarations, seen);
  if (ts.isIdentifier(node)) return inferIdentifierType(node.text, declarations, seen);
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

function namedAssignments(node: ts.Node, declarations: Declarations): NamedAssignments | undefined {
  if (!ts.isVariableDeclaration(node) || !node.initializer || !ts.isObjectLiteralExpression(node.initializer)) return undefined;

  const target = typeReference(node.type);
  if (!target || target.array) return undefined;

  const shape = shapeOfNamedType(target.name, declarations.types, new Set());
  if (!shape) return undefined;

  const properties = node.initializer.properties;
  const assignments = properties.filter(ts.isPropertyAssignment);
  if (assignments.length !== properties.length) return undefined;

  const names = assignments.map((property) => propertyName(property.name));
  if (names.some((name) => name === undefined)) return undefined;

  return { target, shape, properties: assignments, names: names as string[] };
}

function copiedFields(assignments: NamedAssignments): CopiedFields | undefined {
  const copied = assignments.properties.flatMap((property, index) => {
    const name = assignments.names[index]!;
    const source = copiedProperty(property.initializer);
    return source && source.field === name ? [{ name, source: source.source }] : [];
  });
  const sources = [...new Set(copied.map((field) => field.source))];
  if (sources.length !== 1) return undefined;

  const source = sources[0]!;
  const sourceProperty = assignments.properties.find((property) => copiedProperty(property.initializer)?.source === source);
  const sourceExpression = sourceProperty ? copiedSource(sourceProperty.initializer) : undefined;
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
