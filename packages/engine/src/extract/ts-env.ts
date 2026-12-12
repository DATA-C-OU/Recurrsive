/**
 * Where a repository sets an environment variable itself, so that no one who
 * deploys it has to: the `env` block of a Next.js configuration, the `define`
 * map of a bundler (`'process.env.NAME': …`, also handed to DefinePlugin), and
 * an assignment (`process.env.NAME = …`, read where reads are). A variable set
 * this way is part of the code, not of the configuration a deployment owes.
 */

import ts from 'typescript';
import type { EnvVarFact } from '@recurrsive/core';
import { propName } from './ts-options.js';

const NEXT_CONFIGURATION = /(^|\/)next\.config\.[cm]?[jt]s$/;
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
  const visit = (node: ts.Node): void => {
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
