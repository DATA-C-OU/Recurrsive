/**
 * The environment variables a Go file reads: by the standard library's own
 * functions, by the project's helper around them (`getEnv("PORT", "8080")`),
 * by the tags a configuration's fields are filled by (`env:"PORT"`), and by
 * the flags a command line says may come from one (`EnvVars: …`).
 */

import type { EnvVarFact, FactLocation } from '@recurrsive/core';
import { fieldsOf, specsOf, structOf, type GoScopes } from './go-scopes.js';
import { argumentsOf, calleeOf, isFunction, keyedValue, lastName, listedIn, literalElement, operandOf, parametersOf, stringValue, typeName, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Functions handed a variable's name, by the package's path: which argument names it. */
const READS: ReadonlyMap<string, number> = new Map([['os.Getenv', 0], ['os.LookupEnv', 0], ['syscall.Getenv', 0], ['github.com/spf13/viper.BindEnv', 1]]);
/** What a command line's flag may be read from: every argument names one. */
const FLAG_READS = /^github\.com\/urfave\/cli\.EnvVars?$/;
/** The same as a field of the flag, in the earlier versions. */
const FLAG_FIELD = /^EnvVars?$/;
/** Tags that name the variable a field is filled from (caarlos0/env, sethvargo/go-envconfig, go-flags, kong, envconfig). */
const NAMING_TAG = /(?:^|\s)(env|envconfig)\s*:\s*"([^"]*)"/;
/** Tags that give what stands in front of the names of the fields within: one of their own, or a part of the naming one (`env:", prefix=DB_"`). */
const PREFIX_TAG = /(?:^|\s)(envPrefix|env-namespace)\s*:\s*"([^"]*)"/;
const PREFIX_PART = /(?:^|\s)(env)\s*:\s*"[^"]*,\s*prefix=([^",]*)/;
/** What fills a configuration and puts a text before all its names (kelseyhightower's envconfig, with a line between). */
const FILLS = /^github\.com\/kelseyhightower\/envconfig\.(Process|MustProcess)$/;
/** Tags that give the value of a variable that is not set. */
const DEFAULT_TAG = /(?:^|\s)(envDefault|default)\s*:\s*"/;
/** Tags that make a field a flag of the command line, which its help lists with the variable (go-flags, kong). */
const FLAG_TAG = /(?:^|\s)(long|short|help|description)\s*:\s*"/;
/** How a variable is named. */
export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** A text that can hardly be anything but a variable's name. */
const WRITTEN_LIKE_ONE = /^[A-Z][A-Z0-9_]*$/;
/** A function hands its parameters on in this many calls at most: more is a file made to have them. */
const MOST_HANDED = 100;
/** A struct inside a struct is followed this deep for its fields, and a file read for this many: more is a file made to have them. */
const MOST_NESTED = 8;
const MOST_FIELDS = 10_000;

/**
 * A variable read by a name, or through a function, that another file may
 * say: `to` is the function of the project it is handed to (a read, when
 * that reads the variable it is handed), absent for a read by itself;
 * `kept` is the constant that holds the name, where the text is not there.
 * With `sets` it is given a value, and with `worksOut` the program's own
 * environment one the code works out (./env-given.ts).
 */
export interface EnvAsked { to?: string; at: number; name?: string; kept?: string; hasDefault: boolean; sets?: true; worksOut?: true; loc: FactLocation }

/** A function that takes the name of a variable at `at`: it reads it itself, or hands it on to another. */
export interface EnvReader { name: string; at: number; handsTo?: { to: string; at: number } }

/** The variables a call reads. */
export function envReadBy(call: SyntaxNode, callee: SyntaxNode, scopes: GoScopes, loc: (n: SyntaxNode) => FactLocation): { read: EnvVarFact[]; asked: EnvAsked[] } {
  const named = scopes.packageFunction(callee);
  const none = { read: [], asked: [] };
  if (named === undefined) return none;
  const args = argumentsOf(call);
  const names = FLAG_READS.test(named) ? args : args.slice(READS.get(named) ?? args.length);
  const hasDefault = lastName(callee) !== 'Getenv';
  return names.slice(0, READS.has(named) && named.startsWith('os.') ? 1 : undefined).reduce<{ read: EnvVarFact[]; asked: EnvAsked[] }>(({ read, asked }, arg) => {
    const name = textKept(arg, scopes);
    if (name !== undefined) return ENV_NAME.test(name) ? { read: [...read, { name, hasDefault, ...(FLAG_READS.test(named) ? { inHelp: true as const } : {}), loc: loc(arg) }], asked } : { read, asked };
    // `os.Getenv(config.TokenName)`: a constant another file holds
    const kept = constantNamed(arg, scopes);
    return { read, asked: kept === undefined ? asked : [...asked, { at: 0, kept, hasDefault, loc: loc(arg) }] };
  }, none);
}

/** A text written in place, or kept under a constant of the file. */
function textKept(e: SyntaxNode, scopes: GoScopes): string | undefined {
  const x = unwrapped(e);
  if (x.type !== 'identifier') return stringValue(x);
  const given = scopes.givenTo(x);
  const value = given ? (given.parameter || given.of ? undefined : given.value) : scopes.top.get(x.text)?.type === 'const_spec' ? scopes.valueAtTop(x.text) : undefined;
  return value && stringValue(unwrapped(value));
}

/** What another file may hold a text under, as this one names it: `tokenName`, `config.TokenName`. */
function constantNamed(e: SyntaxNode, scopes: GoScopes): string | undefined {
  const x = unwrapped(e);
  if (x.type === 'selector_expression') return scopes.packageOf(operandOf(x)) === undefined ? undefined : x.text;
  return x.type === 'identifier' && !scopes.givenTo(x) && !scopes.top.has(x.text) ? x.text : undefined;
}

/** A text that gives a variable a value, as an environment lists them: `PORT=8080`; and what stands between a name and its value. */
const GIVES = /^([A-Z][A-Z0-9_]*)=/;
const BETWEEN = /^=/;
/** What a program calls an environment it makes. */
const IS_ENVIRONMENT = /env(iron(ment)?)?s?$/i;

/**
 * The variables a program gives its own environment, or that of a process it
 * starts: `os.Setenv("X", "1")`, `append(os.Environ(), "X=1", name+"="+v)`,
 * `cfg.Env[name] = v`. One it only passes on (`"X=" + os.Getenv("X")`) is
 * still read from outside.
 */
export function envSetBy(n: SyntaxNode, scopes: GoScopes, loc: (n: SyntaxNode) => FactLocation): EnvAsked[] {
  const named = (e: SyntaxNode | undefined, value: SyntaxNode | null | undefined): EnvAsked[] => {
    const said = e && envHanded(e, scopes);
    return !said || ('name' in said && value?.text.includes(`"${said.name}"`)) ? [] : [{ at: 0, ...said, hasDefault: false, sets: true, loc: loc(n) }];
  };
  if (n.type === 'interpreted_string_literal') {
    const name = GIVES.exec(stringValue(n) ?? '')?.[1];
    return name === undefined || (n.parent?.type === 'binary_expression' && n.parent.text.includes(`"${name}"`)) ? [] : [{ at: 0, name, hasDefault: false, sets: true, loc: loc(n) }];
  }
  if (n.type === 'binary_expression') return BETWEEN.test(stringValue(n.childForFieldName('right')) ?? '') ? named(n.childForFieldName('left') ?? undefined, n.parent) : [];
  if (n.type === 'assignment_statement') {
    const [target] = listedIn(n.childForFieldName('left'));
    if (target?.type !== 'index_expression' || !IS_ENVIRONMENT.test(lastName(unwrapped(target.childForFieldName('operand')!)) ?? '')) return [];
    return named(target.childForFieldName('index') ?? undefined, n.childForFieldName('right'));
  }
  if (n.type !== 'call_expression') return [];
  const by = scopes.packageFunction(calleeOf(n));
  const args = argumentsOf(n);
  if (by === 'os.Setenv') return named(args[0], args[1]).map((set) => (args[1] && stringValue(args[1]) === undefined ? { ...set, worksOut: true as const } : set));
  return by === 'fmt.Sprintf' && /^%[sv]=/.test(stringValue(args[0]) ?? '') ? named(args[1], n) : [];
}

/** A name of a variable a call may hand to a function of the project: a text written like one, or a constant that holds one. */
export function envHanded(arg: SyntaxNode, scopes: GoScopes): { name: string } | { kept: string } | undefined {
  const name = textKept(arg, scopes);
  if (name !== undefined) return WRITTEN_LIKE_ONE.test(name) ? { name } : undefined;
  const kept = constantNamed(arg, scopes);
  return kept === undefined ? undefined : { kept };
}

/** The parameters of a function that are the name of a variable it reads, or hands to a function that may: `func getEnv(key, fallback string) string`. */
export function readsNamed(fn: SyntaxNode, scopes: GoScopes, named: (callee: SyntaxNode) => string | undefined): Array<Omit<EnvReader, 'name'>> {
  const parameters = parametersOf(fn).map((p) => p.name?.text);
  const found: Array<Omit<EnvReader, 'name'>> = [];
  const look = (n: SyntaxNode): void => {
    if (isFunction(n) && n !== fn) return;
    if (n.type === 'call_expression' && found.length < MOST_HANDED) {
      const callee = calleeOf(n);
      const reads = READS.get(scopes.packageFunction(callee) ?? '');
      argumentsOf(n).forEach((arg, i) => {
        const at = arg.type === 'identifier' ? parameters.indexOf(arg.text) : -1;
        if (at < 0) return;
        const to = reads === undefined ? named(callee) : undefined;
        if (reads === i) found.push({ at });
        else if (to !== undefined && !to.startsWith('.')) found.push({ at, handsTo: { to, at: i } });
      });
    }
    for (const c of n.namedChildren) look(c);
  };
  if (parameters.length > 0) look(fn);
  return found;
}

/** The variables a flag of a command line is read from: `&cli.StringFlag{Name: "addr", EnvVars: []string{"ADDR"}}`. */
export function envOfFlag(element: SyntaxNode, imports: Iterable<string>, loc: (n: SyntaxNode) => FactLocation): EnvVarFact[] {
  if (!FLAG_FIELD.test(element.childForFieldName('key')?.text ?? '') || ![...imports].some((path) => path.startsWith('github.com/urfave/cli'))) return [];
  const value = literalElement(element.childForFieldName('value')!);
  const names = value.type === 'composite_literal' ? listedIn(value.childForFieldName('body')).map(literalElement) : [value];
  const hasDefault = element.parent !== null && keyedValue(element.parent, 'Value') !== undefined;
  return names.flatMap((n) => {
    const name = stringValue(n);
    return name !== undefined && ENV_NAME.test(name) ? [{ name, hasDefault, inHelp: true as const, loc: loc(n) }] : [];
  });
}

/**
 * The variables the fields of the file's types are filled from, by their
 * tags. One in a struct that is a field itself is named with what the field
 * says goes before (`env-namespace:"AUTH"`), wherever the file says it.
 * Another file may put more before it (`envPrefix` on a field there, the
 * prefix the configuration is filled with): the name is then how the
 * variable's ends ({@link EnvVarFact.endsWith}).
 */
export function envOfTags(root: SyntaxNode, scopes: GoScopes, loc: (n: SyntaxNode) => FactLocation): EnvVarFact[] {
  const structs = new Map<string, SyntaxNode>();
  for (const spec of root.namedChildren.flatMap(specsOf)) {
    const struct = structOf(spec);
    if (struct) structs.set(spec.childForFieldName('name')!.text, struct);
  }
  const before = structs.size > 0 ? filledUnder(root, scopes) : '';
  const found: EnvVarFact[] = [];
  let fields = 0;
  const prefixOf = (tag: string): string | undefined => {
    const said = PREFIX_TAG.exec(tag) ?? PREFIX_PART.exec(tag);
    // go-flags puts a line between the two, the others take the prefix as it is
    return said ? `${said[2]!.trim()}${said[1] === 'env-namespace' ? '_' : ''}` : undefined;
  };
  const read = (struct: SyntaxNode, prefix: string, deep: number): void => {
    if (deep > MOST_NESTED) return;
    for (const field of fieldsOf(struct)) {
      if (++fields > MOST_FIELDS) return;
      const tag = stringValue(field.tag) ?? '';
      const naming = NAMING_TAG.exec(tag);
      const name = naming?.[2]?.split(',')[0]?.trim();
      const first = naming?.[1] === 'envconfig' ? before : '';
      if (name && ENV_NAME.test(name)) {
        found.push({ name: `${first}${prefix}${name}`, hasDefault: DEFAULT_TAG.test(tag) || /\bdefault=/.test(tag), ...(first === '' ? { endsWith: true as const } : {}), ...(FLAG_TAG.test(tag) ? { inHelp: true as const } : {}), loc: loc(field.at) });
      }
      const added = prefixOf(tag) ?? '';
      const named = typeName(field.type);
      const within = field.type.type === 'struct_type' ? field.type : added !== '' && named !== undefined ? structs.get(named) : undefined;
      if (within) read(within, `${prefix}${added}`, deep + 1);
    }
  };
  // The types that stand in others are read there, with what goes before their names
  const within = new Set([...structs.values()].flatMap(fieldsOf).filter((f) => prefixOf(stringValue(f.tag) ?? '') !== undefined).flatMap((f) => typeName(f.type) ?? []));
  for (const [name, struct] of structs) if (!within.has(name)) read(struct, '', 0);
  return found;
}

/** What the file fills its configuration under: `envconfig.Process("shop", &c)` reads `SHOP_PORT`. */
function filledUnder(root: SyntaxNode, scopes: GoScopes): string {
  let under = '';
  const look = (n: SyntaxNode): void => {
    if (under !== '') return;
    if (n.type === 'call_expression' && FILLS.test(scopes.packageFunction(calleeOf(n)) ?? '')) {
      const [first] = argumentsOf(n);
      const text = first && textKept(first, scopes);
      if (text) under = `${text.toUpperCase()}_`;
    }
    for (const c of n.namedChildren) look(c);
  };
  look(root);
  return under;
}
