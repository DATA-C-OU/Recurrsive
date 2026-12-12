import ts from 'typescript';
import type { FactLocation, ObjectReconstructionFact } from '@recurrsive/core';

interface TypeInfo {
  name: string;
  array: boolean;
}

type TypeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration;

function entityName(node: ts.EntityName): string {
  return ts.isIdentifier(node) ? node.text : entityName(node.left) + "." + node.right.text;
}

function expressionName(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    const left = expressionName(node.expression);
    return left === undefined ? undefined : left + "." + node.name.text;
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

function declarationsOf(sf: ts.SourceFile): {
  types: Map<string, TypeDeclaration[]>;
  variables: Map<string, Array<ts.VariableDeclaration | ts.ParameterDeclaration>>;
  returns: Map<string, ts.TypeNode[]>;
} {
  const types = new Map<string, TypeDeclaration[]>();
  const variables = new Map<string, Array<ts.VariableDeclaration | ts.ParameterDeclaration>>();
  const returns = new Map<string, ts.TypeNode[]>();
  const add = <T>(map: Map<string, T[]>, name: string, value: T): void => {
    map.set(name, [...(map.get(name) ?? []), value]);
  };

  const visit = (node: ts.Node): void => {
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && node.parent === sf) {
      // Only top-level declarations are resolved. Local/namespace declarations need
      // lexical scope resolution; guessing which one a type name refers to is unsafe.
      add(types, node.name.text, node);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      add(variables, node.name.text, node);
      if (node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) && node.initializer.type) {
        add(returns, node.name.text, node.initializer.type);
      }
    } else if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      add(variables, node.name.text, node);
    } else if (ts.isFunctionDeclaration(node) && node.name && node.type) {
      add(returns, node.name.text, node.type);
    } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.type) {
      add(returns, node.name.text, node.type);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { types, variables, returns };
}

function shapeOfTypeNode(
  node: ts.TypeNode,
  declarations: Map<string, TypeDeclaration[]>,
  seen: Set<string>,
): Set<string> | undefined {
  if (ts.isParenthesizedTypeNode(node)) return shapeOfTypeNode(node.type, declarations, seen);
  if (ts.isTypeLiteralNode(node)) {
    const fields = new Set<string>();
    for (const member of node.members) {
      if (!ts.isPropertySignature(member)) continue;
      const name = propertyName(member.name);
      if (name !== undefined) fields.add(name);
    }
    return fields;
  }
  if (ts.isIntersectionTypeNode(node)) {
    const fields = new Set<string>();
    for (const part of node.types) {
      const found = shapeOfTypeNode(part, declarations, seen);
      if (!found) return undefined;
      for (const field of found) fields.add(field);
    }
    return fields;
  }
  if (!ts.isTypeReferenceNode(node)) return undefined;
  return shapeOfNamedType(entityName(node.typeName), declarations, seen);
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
  const fields = new Set<string>();

  for (const declaration of found) {
    if (ts.isInterfaceDeclaration(declaration)) {
      for (const member of declaration.members) {
        if (!ts.isPropertySignature(member)) continue;
        const field = propertyName(member.name);
        if (field !== undefined) fields.add(field);
      }
      for (const clause of declaration.heritageClauses ?? []) {
        if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
        for (const parent of clause.types) {
          const parentName = expressionName(parent.expression);
          if (!parentName) return undefined;
          const inherited = shapeOfNamedType(parentName, declarations, next);
          if (!inherited) return undefined;
          for (const field of inherited) fields.add(field);
        }
      }
    } else {
      const own = shapeOfTypeNode(declaration.type, declarations, next);
      if (!own) return undefined;
      for (const field of own) fields.add(field);
    }
  }
  return fields;
}

function sameType(a: TypeInfo | undefined, b: TypeInfo): boolean {
  return a !== undefined && !a.array && a.name === b.name;
}

function inferExpressionType(
  expression: ts.Expression,
  variables: Map<string, Array<ts.VariableDeclaration | ts.ParameterDeclaration>>,
  returns: Map<string, ts.TypeNode[]>,
  seen: Set<string>,
): TypeInfo | undefined {
  const node = unwrapExpression(expression);
  if (ts.isAwaitExpression(node)) return inferExpressionType(node.expression, variables, returns, seen);

  if (ts.isIdentifier(node)) {
    if (seen.has(node.text)) return undefined;
    const candidates = variables.get(node.text);
    if (!candidates?.length) return undefined;
    const inferred = candidates.map((declaration) => {
      const annotated = typeReference(declaration.type);
      if (annotated) return annotated;
      if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
        return inferExpressionType(declaration.initializer, variables, returns, new Set(seen).add(node.text));
      }
      return undefined;
    });
    const first = inferred[0];
    return first && inferred.every((item) => item?.name === first.name && item.array === first.array) ? first : undefined;
  }

  if (ts.isNewExpression(node)) {
    const name = expressionName(node.expression);
    return name ? { name, array: false } : undefined;
  }

  if (ts.isCallExpression(node)) {
    if (ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (method === 'all' && node.typeArguments?.length === 1) {
        const item = typeReference(node.typeArguments[0]);
        return item ? { ...item, array: true } : undefined;
      }
      if (method === 'find') {
        const receiver = inferExpressionType(node.expression.expression, variables, returns, seen);
        return receiver?.array ? { ...receiver, array: false } : undefined;
      }
    }
    if (ts.isIdentifier(node.expression)) {
      const signatures = returns.get(node.expression.text);
      if (signatures?.length === 1) return typeReference(signatures[0]);
    }
  }

  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    const left = inferExpressionType(node.left, variables, returns, seen);
    const right = inferExpressionType(node.right, variables, returns, seen);
    return left && right && left.name === right.name && left.array === right.array ? left : undefined;
  }

  if (ts.isConditionalExpression(node)) {
    const left = inferExpressionType(node.whenTrue, variables, returns, seen);
    const right = inferExpressionType(node.whenFalse, variables, returns, seen);
    return left && right && left.name === right.name && left.array === right.array ? left : undefined;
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

/**
 * Finds local, statically provable copies of a typed record that enumerate
 * most of its fields but omit others. It deliberately leaves imported types,
 * unresolved source types, spreads and cross-file inference to other tools.
 */
export function extractObjectReconstructions(
  sf: ts.SourceFile,
  loc: (node: ts.Node) => FactLocation,
): ObjectReconstructionFact[] {
  const { types, variables, returns } = declarationsOf(sf);
  const findings: ObjectReconstructionFact[] = [];

  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.initializer
      && ts.isObjectLiteralExpression(node.initializer)
    ) {
      const target = typeReference(node.type);
      if (target && !target.array) {
        const shape = shapeOfNamedType(target.name, types, new Set());
        const properties = node.initializer.properties;
        const assignments = properties.filter(ts.isPropertyAssignment);
        const hasOnlyNamedAssignments = assignments.length === properties.length
          && assignments.every((property) => propertyName(property.name) !== undefined);
        if (shape && hasOnlyNamedAssignments && assignments.length > 0) {
          const names = assignments.map((property) => propertyName(property.name)!);
          const sourceFields = assignments.map((property) => copiedProperty(property.initializer));
          const copied = assignments.flatMap((property, index) => {
            const name = names[index]!;
            const source = sourceFields[index];
            return source && source.field === name ? [{ name, source: source.source }] : [];
          });
          const sources = new Set(copied.map((field) => field.source));
          const source = sources.size === 1 ? [...sources][0] : undefined;
          const copiedNames = new Set(copied.map((field) => field.name));
          const sourceAccess = source
            ? assignments.find((property, index) => sourceFields[index]?.source === source)?.initializer
            : undefined;
          const sourceExpression = sourceAccess ? copiedSource(sourceAccess) : undefined;
          const inferred = sourceExpression
            ? inferExpressionType(sourceExpression, variables, returns, new Set())
            : undefined;
          const omitted = [...shape].filter((field) => !names.includes(field)).sort();
          if (
            source
            && sameType(inferred, target)
            && copied.length >= 3
            && copied.length / assignments.length >= 0.6
            && omitted.length > 0
            && new Set(names).size === names.length
          ) {
            findings.push({
              typeName: target.name,
              source,
              copiedFields: [...copiedNames].sort(),
              omittedFields: omitted,
              loc: loc(node.initializer),
            });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
}
