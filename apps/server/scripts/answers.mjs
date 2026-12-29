#!/usr/bin/env node
/**
 * What each operation of the API answers, read from the code that answers it.
 *
 * Every route hands its answer to `reply.send(...)`, after `reply.status(n)`
 * where it is not 200. This reads the type of what is sent, with the
 * TypeScript compiler, in the route's handler and in every function the
 * handler gives its reply to: the statuses an operation answers and the shape
 * of each answer, as JSON holds it (a date is a text, a field that is
 * `undefined` is left out), with the refusals thrown on the way (`HttpError`)
 * and the reason each gives a program in `code`. Nothing about an answer is
 * written a second time by hand, so nothing can be forgotten when a route
 * changes; the words beside a field are its type's own comment.
 *
 * It writes `src/routes/answers.ts`, which the OpenAPI document, the page at
 * `/api/docs` and the website's reference are printed from. A test fails when
 * that file is not what the code says, and every answer the server gives in
 * its own tests is held to it (`src/__tests__/helpers/answers-as-described.ts`),
 * so a type that says less, or other, than what is sent is found too.
 *
 *   node apps/server/scripts/answers.mjs
 */

import { writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { PRODUCT } from '../../../packages/core/src/product.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES = join(ROOT, '../../packages');
export const FILE = join(ROOT, 'src/routes/answers.ts');
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

/** The server's sources and the packages' as one program, with the server's own compiler options: nothing has to be built, and every comment is there. */
function serverProgram() {
  const config = ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
  const paths = { '#*': [join(PACKAGES, '*/src/index.ts')] };
  return ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true, incremental: false, composite: false, rootDir: undefined, paths });
}

/**
 * A type as the JSON Schema of the values it serializes to. A type the
 * product exports by a name (`Opportunity`) is described once, under that
 * name, and referred to: `named` holds what each name stands for.
 */
class Shapes {
  constructor(checker, names) {
    this.checker = checker;
    this.names = names;
    this.named = {};
    /** The named types by the fields they have: where a type without a name looks for its own. */
    this.byFields = new Map();
    for (const type of names.keys()) this.byFields.set(this.fieldsOf(type), [...(this.byFields.get(this.fieldsOf(type)) ?? []), type]);
    /** Where an answer is of any kind: the type says nothing there. */
    this.unsaid = new Set();
  }

  of(type, at) {
    const shape = this.names.has(type) ? undefined : this.inline(type, at);
    const known = shape ? this.sameAs(type, shape) : type;
    if (!known) return shape;
    const name = this.names.get(known);
    if (!(name in this.named)) {
      this.named[name] = {}; // known before it is described: a type may hold itself
      const says = commentOf(known.aliasSymbol ?? known.getSymbol(), this.checker);
      this.named[name] = { ...(says ? { description: says } : {}), ...this.inline(known, name) };
    }
    return { $ref: `#/components/schemas/${name}` };
  }

  fieldsOf(type) {
    return this.checker.getPropertiesOfType(type).map((p) => p.getName()).sort().join();
  }

  /**
   * The named type that says exactly what a type without a name says. What a
   * function returns, and what a schema infers inside another, is a type of
   * its own to the compiler, though it is an `Evidence` to whoever reads it.
   */
  sameAs(type, shape) {
    // One or two fields are said as quickly as a name, and may be alike by chance
    if (shape.type !== 'object' || Object.keys(shape.properties ?? {}).length < 3) return undefined;
    return (this.byFields.get(this.fieldsOf(type)) ?? []).find((named) => {
      const open = new Set(this.unsaid);
      const same = inOneOrder(this.inline(named, this.names.get(named))) === inOneOrder(shape);
      if (!same) this.unsaid = open;
      return same;
    });
  }

  inline(type, at) {
    const { checker } = this;
    const { flags } = type;
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
      this.unsaid.add(at);
      return {};
    }
    if (type.isUnion()) return this.union(type, at);
    if (flags & ts.TypeFlags.Null) return { type: 'null' };
    if (type.isStringLiteral() || type.isNumberLiteral()) return { type: typeof type.value, enum: [type.value] };
    if (flags & ts.TypeFlags.BooleanLiteral) return { type: 'boolean', enum: [checker.typeToString(type) === 'true'] };
    if (flags & (ts.TypeFlags.StringLike)) return { type: 'string' };
    if (flags & (ts.TypeFlags.NumberLike)) return { type: 'number' };
    if (flags & ts.TypeFlags.BooleanLike) return { type: 'boolean' };
    if (checker.isTupleType(type)) return { type: 'array', prefixItems: checker.getTypeArguments(type).map((t, i) => this.of(t, `${at}[${i}]`)) };
    if (checker.isArrayType(type)) return { type: 'array', items: this.of(checker.getTypeArguments(type)[0], `${at}[]`) };
    // `Opportunity & { ranking }`: the named part by its name, and what is beside it
    if (type.isIntersection() && type.types.some((t) => this.names.has(t))) return { allOf: type.types.map((t) => this.of(t, at)) };
    return this.object(type, at);
  }

  union(type, at) {
    // What is not there is said by the field that is optional, not by its value
    const members = type.types.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)));
    const orNull = members.some((t) => t.flags & ts.TypeFlags.Null);
    const literals = members.filter((t) => t.isStringLiteral() || t.isNumberLiteral());
    const booleans = members.filter((t) => t.flags & ts.TypeFlags.BooleanLiteral);
    const rest = members.filter((t) => !(t.flags & (ts.TypeFlags.Null | ts.TypeFlags.BooleanLiteral)) && !literals.includes(t));
    const kinds = [
      ...['string', 'number'].flatMap((kind) => {
        const values = literals.map((t) => t.value).filter((v) => typeof v === kind);
        return values.length > 0 ? [{ type: kind, enum: values }] : [];
      }),
      ...(booleans.length === 2 ? [{ type: 'boolean' }] : booleans.map((t) => this.inline(t, at))),
      ...rest.map((t) => this.of(t, at)),
    ];
    // Two members of one shape are one: `{ a: string } | { a: string }`
    const shapes = merged([...new Map(kinds.map((k) => [inOneOrder(k), k])).values()]);
    if (shapes.length === 1 && !orNull) return shapes[0];
    const [only] = shapes;
    if (shapes.length === 1 && typeof only.type === 'string') return { ...only, type: [only.type, 'null'], ...(only.enum ? { enum: [...only.enum, null] } : {}) };
    return shapes.length === 0 ? { type: 'null' } : { anyOf: [...shapes, ...(orNull ? [{ type: 'null' }] : [])] };
  }

  object(type, at) {
    const { checker } = this;
    if (type.getSymbol()?.getName() === 'Date') return { type: 'string', format: 'date-time' };
    const properties = {};
    const required = [];
    for (const property of checker.getPropertiesOfType(type)) {
      const of = checker.getTypeOfSymbol(property);
      if (of.getCallSignatures().length > 0) continue; // a method is not data
      const present = checker.getNonNullableType(of);
      if (of.flags & ts.TypeFlags.Undefined || (present.flags & ts.TypeFlags.Never && !(of.flags & ts.TypeFlags.Null || (of.isUnion() && of.types.some((t) => t.flags & ts.TypeFlags.Null))))) continue; // never there
      const name = property.getName();
      const may = Boolean(property.flags & ts.SymbolFlags.Optional) || (of.isUnion() && of.types.some((t) => t.flags & ts.TypeFlags.Undefined));
      const says = commentOf(property, checker);
      const shape = this.of(of, `${at}.${name}`);
      // Beside a reference too: OpenAPI 3.1 lets a reference be described where it is used
      properties[name] = says ? { ...shape, description: says } : shape;
      if (!may) required.push(name);
    }
    const others = checker.getIndexInfoOfType(type, ts.IndexKind.String);
    return {
      type: 'object',
      ...(Object.keys(properties).length > 0 ? { properties } : {}),
      ...(required.length > 0 ? { required } : {}),
      ...(others ? { additionalProperties: this.of(others.type, `${at}.*`) } : {}),
    };
  }
}

/** What the code says beside a type or a field, as one line; a link to another name is that name. */
function commentOf(symbol, checker) {
  return ts.displayPartsToString(symbol?.getDocumentationComment(checker) ?? []).replace(/\{@link\s+([^}\s]+)\s*\}/g, '`$1`').replace(/\s+/g, ' ').trim();
}

/** Several answers as one shape: two that differ in one field alone are one, that field being either, or there or not. */
function merged(shapes) {
  const kept = [];
  for (const shape of shapes) {
    const at = kept.findIndex((other) => fieldBetween(other, shape) !== undefined);
    if (at < 0) { kept.push(shape); continue; }
    const other = kept[at];
    const field = fieldBetween(other, shape);
    const said = [other, shape].flatMap(({ properties }) => (properties[field] ? properties[field].anyOf ?? [properties[field]] : []));
    const properties = { ...other.properties, ...shape.properties, [field]: said.length === 1 ? said[0] : { anyOf: said } };
    const always = (s) => (s.required ?? []).includes(field);
    kept[at] = { ...other, properties, required: Object.keys(properties).filter((name) => (name === field ? always(other) && always(shape) : other.required?.includes(name))) };
  }
  return kept;
}

const either = (shapes) => (merged(shapes).length === 1 ? merged(shapes)[0] : { anyOf: merged(shapes) });

/** The one field two objects say differently, or that one of them alone has, everything else being the same; undefined when there is no such field. */
function fieldBetween(a, b) {
  if (a.type !== 'object' || b.type !== 'object' || !a.properties || !b.properties) return undefined;
  const said = (s, name) => (s.properties[name] ? inOneOrder([s.properties[name], (s.required ?? []).includes(name)]) : undefined);
  const differ = [...new Set([...Object.keys(a.properties), ...Object.keys(b.properties)])].filter((name) => said(a, name) !== said(b, name));
  return differ.length === 1 ? differ[0] : undefined;
}

/** A shape as a text that is the same for two that say the same, whatever the order they say it in. */
const inOneOrder = (shape) => JSON.stringify(shape, (key, value) => (key === 'required' ? [...value].sort()
  : value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

/**
 * The name each type has in the product's own packages and the server: what a
 * shape is called. An exported name comes before one a file keeps to itself.
 * `packages/tools` reads the answers, and says again in words of its own what
 * they are: a shape is not named after its reader.
 */
function typeNames(program, checker) {
  const names = new Map();
  const taken = new Set();
  const own = program.getSourceFiles()
    .filter((f) => !f.isDeclarationFile && (f.fileName.startsWith(`${ROOT}${sep}src`) || (f.fileName.startsWith(`${PACKAGES}${sep}`) && !f.fileName.startsWith(`${PACKAGES}${sep}tools${sep}`))))
    .sort((a, b) => (a.fileName < b.fileName ? -1 : 1));
  const declared = own.flatMap((file) => file.statements.filter((s) => ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)));
  const isExported = (s) => Boolean(ts.getCombinedModifierFlags(s) & ts.ModifierFlags.Export);
  for (const declaration of [...declared.filter(isExported), ...declared.filter((s) => !isExported(s))]) {
    if (declaration.typeParameters?.length) continue; // a generic one is described where it is used
    const type = checker.getTypeAtLocation(declaration.name);
    // Only what is worth a name of its own: a thing with fields
    if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || checker.isArrayType(type) || checker.getPropertiesOfType(type).length === 0 || names.has(type)) continue;
    const name = declaration.name.text;
    // Two things of one name: the second is described where it is used, under no name, rather than mistaken for the first
    if (taken.has(name)) continue;
    taken.add(name);
    names.set(type, name);
  }
  return names;
}

/** Where some code answers: each `reply.….send(x)` and `reply.….redirect(to)`, in it and in every function it hands the reply to. */
function* answersIn(node, reply, checker, seen = new Set()) {
  const calls = [];
  const walk = (n) => {
    if (ts.isCallExpression(n)) calls.push(n);
    ts.forEachChild(n, walk);
  };
  walk(node);
  const isReply = (n) => ts.isIdentifier(n) && checker.getSymbolAtLocation(n) === reply;
  for (const call of calls) {
    if (ts.isPropertyAccessExpression(call.expression) && ['send', 'redirect'].includes(call.expression.name.text)) {
      const set = new Map();
      let on = call.expression.expression;
      while (ts.isCallExpression(on) && ts.isPropertyAccessExpression(on.expression)) {
        const { text } = on.expression.name;
        if (text === 'status' || text === 'code') set.set('status', on.arguments[0]);
        if (text === 'type') set.set('media', on.arguments[0]);
        if (text === 'header' && on.arguments[0]?.text?.toLowerCase() === 'content-type') set.set('media', on.arguments[1]);
        on = on.expression.expression;
      }
      if (!isReply(on)) continue;
      const redirects = call.expression.name.text === 'redirect';
      yield { redirects, status: redirects ? call.arguments[1] : set.get('status'), media: set.get('media'), sent: redirects ? undefined : call.arguments[0] };
      continue;
    }
    // `sendNoAnalysis(reply)`: what it sends is this operation's too
    const at = call.arguments.findIndex(isReply);
    if (at < 0) continue;
    const declaration = checker.getResolvedSignature(call)?.getDeclaration();
    const parameter = declaration?.parameters[at];
    if (!declaration?.body || !parameter || !ts.isIdentifier(parameter.name) || seen.has(declaration)) continue;
    seen.add(declaration);
    yield* answersIn(declaration.body, checker.getSymbolAtLocation(parameter.name), checker, seen);
  }
}

/** The values an argument may have, as its type says them; none when it may be any. */
function valuesOf(argument, checker) {
  return literals(checker.getTypeAtLocation(argument));
}

const literals = (type) => (type.isUnion() ? type.types : [type]).filter((t) => t.isNumberLiteral() || t.isStringLiteral()).map((t) => t.value);

/** What an object literal says of a field, as written there. */
const written = (sent, field) => (sent && ts.isObjectLiteralExpression(sent) ? sent.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === field)?.initializer : undefined);

/** The machine-readable reasons a type allows in `code`. */
function codesOf(type, sent, checker) {
  const said = written(sent, 'code');
  if (said) return valuesOf(said, checker);
  const code = type.getProperty('code');
  return code ? literals(checker.getTypeOfSymbol(code)) : [];
}

/** The class of the error whose own field an expression reads (`err.code`, where err is an AccountConflictError); undefined when it is none. */
function errorRead(expression, checker) {
  if (!expression || !ts.isPropertyAccessExpression(expression)) return undefined;
  const declaration = checker.getTypeAtLocation(expression.expression).getSymbol()?.valueDeclaration;
  return declaration && ts.isClassDeclaration(declaration) ? declaration : undefined;
}

/**
 * The errors some code makes, in it and in every function of the server it
 * calls, by class, each with the status and the reason it is made with: what
 * an operation refuses is thrown far from the route that answers it. One the
 * caller keeps to itself is not an answer: under a `catch` that passes
 * nothing on, or in work nobody waits for.
 */
function* errorsMade(node, checker, seen = new Set()) {
  const passesOn = (clause) => {
    let passes = false;
    const look = (n) => {
      if (ts.isThrowStatement(n) || (ts.isCallExpression(n) && n.arguments.some((x) => ts.isIdentifier(x) && x.text === 'reply'))) passes = true;
      else ts.forEachChild(n, look);
    };
    look(clause);
    return passes;
  };
  const calls = [];
  function* walk(n) {
    if (ts.isVoidExpression(n)) return;
    if (ts.isTryStatement(n) && n.catchClause && !passesOn(n.catchClause)) {
      yield* walk(n.catchClause);
      if (n.finallyBlock) yield* walk(n.finallyBlock);
      return;
    }
    if (ts.isCallExpression(n)) {
      if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'catch') return;
      calls.push(n);
    }
    const made = ts.isNewExpression(n) ? checker.getResolvedSignature(n)?.getDeclaration() : undefined;
    if (made && ts.isClassDeclaration(made.parent)) {
      const given = (name) => n.arguments[made.parameters.findIndex((p) => p.name.getText() === name)];
      const [status, code] = [given('statusCode'), given('code')].map((x) => (x ? valuesOf(x, checker) : []));
      if (status.length + code.length > 0) yield { error: made.parent, status, code };
    }
    for (const child of n.getChildren()) yield* walk(child);
  }
  yield* walk(node);
  for (const call of calls) {
    const declaration = checker.getResolvedSignature(call)?.getDeclaration();
    if (!declaration?.body || seen.has(declaration) || !declaration.getSourceFile().fileName.startsWith(`${ROOT}${sep}src`)) continue;
    seen.add(declaration);
    yield* errorsMade(declaration.body, checker, seen);
  }
}

/** Every answer the code gives, what each named shape holds, and what could not be read. */
export function readAnswers() {
  const program = serverProgram();
  const checker = program.getTypeChecker();
  const shapes = new Shapes(checker, typeNames(program, checker));
  const operations = {};
  /** An answer whose status or kind of content is any the code computes: its type has to say which. */
  const unread = new Set();
  const sources = program.getSourceFiles().filter((f) => f.fileName.startsWith(`${ROOT}${sep}src`)).sort((a, b) => (a.fileName < b.fileName ? -1 : 1));
  for (const source of sources) {
    const visit = (node) => {
      ts.forEachChild(node, visit);
      if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || !METHODS.has(node.expression.name.text) || node.arguments.length < 2) return;
      const [url] = valuesOf(node.arguments[0], checker);
      const handler = node.arguments.at(-1);
      if (typeof url !== 'string' || !url.startsWith('/') || !(ts.isArrowFunction(handler) || ts.isFunctionExpression(handler))) return;
      const key = `${node.expression.name.text.toUpperCase()} ${url}`;
      const reply = handler.parameters[1];
      if (!reply || !ts.isIdentifier(reply.name)) return;
      const answered = new Map();
      const answer = (code) => answered.get(code) ?? answered.set(code, { media: new Set(), shapes: new Map(), codes: new Set() }).get(code);
      const made = [...errorsMade(handler.body, checker)];
      const put = (code, kinds, type, reasons) => {
        const of = answer(code);
        kinds.forEach((kind) => of.media.add(kind));
        reasons.forEach((reason) => of.codes.add(reason));
        if (!type) return;
        const shape = shapes.of(type, `${key} ${code}`);
        of.shapes.set(inOneOrder(shape), shape);
      };
      for (const { redirects, status, media, sent } of answersIn(handler.body, checker.getSymbolAtLocation(reply.name), checker)) {
        const type = sent && checker.getTypeAtLocation(sent);
        const kinds = !sent ? [] : media ? valuesOf(media, checker).map((kind) => kind.split(';')[0]) : [type.flags & ts.TypeFlags.StringLike ? 'text/plain' : 'application/json'];
        // A text, or a stream of it, sent as a kind of content of its own is a file (a report, a graph), not a JSON value
        const holds = media && (type.flags & ts.TypeFlags.StringLike || type.getProperty('pipe')) ? undefined : type;
        if (media && kinds.length === 0) unread.add(`${key}: its kind of content, ${media.getText()}`);
        // `reply.status(err.statusCode).send({ …, code: err.code })`: what the errors made on the way say
        const [statusOf, codeOf] = [errorRead(status, checker), errorRead(written(sent, 'code'), checker)];
        if (statusOf || codeOf) {
          for (const { error, ...of } of made) {
            if (error !== (statusOf ?? codeOf)) continue;
            for (const code of statusOf ? of.status : valuesOf(status, checker)) put(code, kinds, type, of.code);
          }
          continue;
        }
        // `reply.status(refusal.status).send(refusal.body)`: each kind of refusal has a status and a body of its own
        const pairs = status && sent && ts.isPropertyAccessExpression(status) && ts.isPropertyAccessExpression(sent) && status.expression.getText() === sent.expression.getText()
          ? checker.getTypeAtLocation(status.expression) : undefined;
        if (pairs?.isUnion()) {
          for (const member of pairs.types) {
            const [code, body] = [status, sent].map((x) => checker.getTypeOfSymbol(member.getProperty(x.name.text)));
            literals(code).forEach((c) => put(c, kinds, body, codesOf(body, undefined, checker)));
          }
          continue;
        }
        const codes = status ? valuesOf(status, checker) : [redirects ? 302 : 200];
        // A refusal thrown with its status is read where it is thrown (below), not where every one is answered
        if (codes.length === 0 && !(type && shapes.names.get(type) === ERROR)) unread.add(`${key}: its status, ${status.getText()}`);
        for (const code of codes) put(code, kinds, holds, sent && code >= 400 ? codesOf(type, sent, checker) : []);
      }
      for (const { error, status, code } of made) if (isThrown(error, checker)) status.forEach((of) => put(of, [], undefined, code));
      operations[key] = Object.fromEntries([...answered].sort(([a], [b]) => a - b).flatMap(([code, { media, shapes: found, codes }]) => {
        const all = [...found.values()].filter((shape) => code < 400 || !isError(shape));
        // Any operation may fail as the server did not expect: the document says so once
        if (code === 500 && all.length === 0) return [];
        return [[code, {
          ...(media.size > 0 && (code < 400 || all.length > 0) ? { media: [...media].sort() } : {}),
          ...(all.length > 0 ? { schema: either(all) } : {}),
          ...(codes.size > 0 ? { codes: [...codes].sort() } : {}),
        }]];
      }));
    };
    visit(source);
  }
  shapes.of(checker.getTypeAtLocation(declarationOf(program, ERROR).name), ERROR);
  const inOrder = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { operations: inOrder(operations), shapes: inOrder(shapes.named), unsaid: [...shapes.unsaid].sort(), unread: [...unread].sort() };
}

/** What every refusal and failure is, unless an operation says otherwise: described once. */
const ERROR = 'ErrorResponse';

/** The error thrown with the status it is answered with, wherever that is known. */
const THROWN = 'HttpError';

/** Whether a class of error is that one, or made from it. */
function isThrown(error, checker) {
  if (error.name?.text === THROWN) return true;
  const from = error.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
  const symbol = from && checker.getSymbolAtLocation(from);
  const its = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
  return its !== undefined && ts.isClassDeclaration(its) && isThrown(its, checker);
}

/** Whether an error says no more than every error may: then it is not described again. */
function isError(shape) {
  const { properties = {} } = shape;
  return shape.$ref === `#/components/schemas/${ERROR}` || (['error', 'message'].every((name) => name in properties) && Object.keys(properties).every((name) => ['error', 'message', 'code', 'statusCode', 'requestId', 'retryAfter'].includes(name)));
}

function declarationOf(program, name) {
  return program.getSourceFiles().filter((f) => f.fileName.startsWith(`${ROOT}${sep}src`)).flatMap((f) => f.statements).find((s) => ts.isInterfaceDeclaration(s) && s.name.text === name);
}

/** The file as it is written. */
export function answersFile({ operations, shapes }) {
  return `/**
 * What each operation of the API answers.
 *
 * Generated from the routes by apps/server/scripts/answers.mjs; do not edit.
 */

/** What an operation answers with one status. */
export interface Answer {
  /** The kinds of content it may be; none when there is nothing in it. */
  readonly media?: readonly string[];
  /** The JSON Schema of what it holds, the shapes below referred to by name; none when it is a file. An error with none is the one every error is (ErrorResponse). */
  readonly schema?: Readonly<Record<string, unknown>>;
  /** Of an error: the reasons it may give, as its code. */
  readonly codes?: readonly string[];
}

/** By operation, then by status. */
export const ANSWERS: Readonly<Record<string, Readonly<Record<string, Answer>>>> = ${JSON.stringify(operations, null, 1)};

/** The shapes answers are made of, by name. */
export const SHAPES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = ${JSON.stringify(shapes, null, 1)};
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = readAnswers();
  writeFileSync(FILE, answersFile(read));
  console.log(`${Object.keys(read.operations).length} operations, ${Object.keys(read.shapes).length} shapes → ${relative(process.cwd(), FILE)}`);
  if (read.unread.length > 0) console.log(`${read.unread.length} answers could not be read:\n  ${read.unread.join('\n  ')}`);
  if (read.unsaid.length > 0) console.log(`${read.unsaid.length} places the types leave open:\n  ${read.unsaid.join('\n  ')}`);
}
