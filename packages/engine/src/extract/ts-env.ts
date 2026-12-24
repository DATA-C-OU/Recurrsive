/**
 * Where a repository sets an environment variable itself, so that no one who
 * deploys it has to: the `env` block of a Next.js configuration, the `define`
 * map of a bundler (`'process.env.NAME': …`, also handed to DefinePlugin), and
 * an assignment (`process.env.NAME = …`, read where reads are), and what a
 * program gives a process it starts (`spawn(command, { env: {
 * ...process.env, NAME: '1' } })`). A variable set this way is part of the
 * code, not of the configuration a deployment owes.
 */

import ts from 'typescript';
import type { EnvVarFact } from '@recurrsive/core';
import { propName } from './ts-options.js';

const NEXT_CONFIGURATION = /(^|\/)next\.config\.[cm]?[jt]s$/;
/** How a variable is named. */
const IS_VARIABLE = /^[A-Z][A-Z0-9_]*$/;
/** What a program calls an environment it makes: `env`, `childEnv`. */
const IS_ENVIRONMENT = /(^|\.)(env|\w+Env)$/;
const DEFINED = /^(?:process\.env|import\.meta\.env)\.([A-Za-z_][A-Za-z0-9_]*)$/;

/** The variables a file defines for the code it builds. */
export function environmentDefinitions(sf: ts.SourceFile, path: string): EnvVarFact[] {
  const out: EnvVarFact[] = [];
  const at = (node: ts.Node): EnvVarFact['loc'] => {
    const p = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return { file: path, line: p.line + 1, column: p.character + 1 };
  };
  const set = (name: string, node: ts.Node): void => {
    out.push({ name, hasDefault: false, sets: true, loc: at(node) });
  };
  const isNextConfiguration = NEXT_CONFIGURATION.test(path);
  /** `{ 'process.env.NAME': … }`: the names a define map gives a value. */
  const defined = (map: ts.Node | undefined): void => {
    if (!map || !ts.isObjectLiteralExpression(map)) return;
    for (const p of map.properties) {
      const key = ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) ? propName(p.name) : undefined;
      const name = key ? DEFINED.exec(key)?.[1] : undefined;
      if (name) set(name, p);
    }
  };
  /** The variables of an environment made in place; one the program only passes on is still read from outside. */
  const made = (environment: ts.ObjectLiteralExpression): void => {
    for (const p of environment.properties) {
      const name = ts.isPropertyAssignment(p) ? propName(p.name) : undefined;
      if (name !== undefined && IS_VARIABLE.test(name) && !(p as ts.PropertyAssignment).initializer.getText(sf).includes(name)) set(name, p);
    }
  };
  const isEnvironment = (o: ts.ObjectLiteralExpression): boolean =>
    o.properties.some((p) => ts.isSpreadAssignment(p) && p.expression.getText(sf) === 'process.env') || (ts.isPropertyAssignment(o.parent) && propName(o.parent.name) === 'env' && !isNextConfiguration);
  /** `childEnv.NAME = …`, of an environment made for a process. */
  const given = (node: ts.BinaryExpression): void => {
    const target = node.left;
    if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target)) return;
    const name = ts.isPropertyAccessExpression(target) ? target.name.text : ts.isStringLiteralLike(target.argumentExpression) ? target.argumentExpression.text : undefined;
    const of = target.expression.getText(sf);
    if (name !== undefined && IS_VARIABLE.test(name) && of !== 'process.env' && IS_ENVIRONMENT.test(of) && !node.right.getText(sf).includes(name)) set(name, node);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node) && isEnvironment(node)) made(node);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) given(node);
    if (ts.isPropertyAssignment(node)) {
      const name = propName(node.name);
      if (name === 'define') defined(node.initializer);
      if (name === 'env' && isNextConfiguration && ts.isObjectLiteralExpression(node.initializer)) {
        for (const p of node.initializer.properties) {
          const key = ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) ? propName(p.name) : undefined;
          if (key) set(key, p);
        }
      }
    }
    if (ts.isNewExpression(node) && /(^|\.)DefinePlugin$/.test(node.expression.getText(sf))) defined(node.arguments?.[0]);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
